/* eslint-env mocha */

const assert = require('assert')
const { EventEmitter } = require('events')
const minecraftData = require('minecraft-data')
const { Vec3 } = require('vec3')
const goto = require('../lib/goto')
const { pathfinder } = require('../index')
const { GoalBlock, GoalFollow, GoalY } = require('../lib/goals')

const START = new Vec3(0.5, 64, 0.5)
const GOAL = new GoalBlock(10, 64, 0)
const WATCHED_EVENTS = ['goal_reached', 'path_update', 'goal_updated', 'path_stop', 'physicsTick']

function delay (ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function createBot (options = {}) {
  const bot = new EventEmitter()
  bot.entity = { position: (options.position ?? START).clone() }
  bot.stopCalls = 0
  bot.goals = []

  let goal = null
  bot.pathfinder = {
    get goal () {
      return goal
    },
    setGoal (newGoal, dynamic = false) {
      goal = newGoal
      bot.goals.push(newGoal)
      bot.emit('goal_updated', newGoal, dynamic)
    },
    stop () {
      bot.stopCalls++
      bot.emit('path_stop')
    }
  }

  if (options.isMining) bot.pathfinder.isMining = options.isMining
  if (options.isBuilding) bot.pathfinder.isBuilding = options.isBuilding

  return bot
}

function createPluginBot () {
  const bot = new EventEmitter()
  bot.registry = minecraftData('1.16.5')
  bot.entity = {
    position: START.clone(),
    velocity: new Vec3(0, 0, 0),
    effects: {},
    onGround: true,
    isInWater: false
  }
  bot.inventory = { items: () => [] }
  bot.blockAt = () => null
  bot.setControlState = () => {}
  bot.clearControlStates = () => {}
  bot.look = () => {}
  bot.lookAt = () => {}
  bot.physics = {}
  pathfinder(bot)
  return bot
}

function assertListenersCleaned (bot) {
  for (const event of WATCHED_EVENTS) {
    assert.strictEqual(bot.listenerCount(event), 0, `${event} listener was not removed`)
  }
}

/**
 * Records every timer goto creates and whether it was explicitly cleared. Timers that fire
 * naturally are not marked as cleared.
 */
async function withTimerSpy (fn) {
  const realSetTimeout = global.setTimeout
  const realClearTimeout = global.clearTimeout
  const handles = new Map()
  const cleared = new Set()

  global.setTimeout = function (callback, ms, ...args) {
    const handle = realSetTimeout(callback, ms, ...args)
    if (ms > 0) handles.set(handle, ms)
    return handle
  }
  global.clearTimeout = function (handle) {
    if (handles.has(handle)) cleared.add(handle)
    return realClearTimeout(handle)
  }

  try {
    return await fn({ handles, cleared })
  } finally {
    global.setTimeout = realSetTimeout
    global.clearTimeout = realClearTimeout
  }
}

function assertAllTimersCleared (handles, cleared) {
  for (const [handle, ms] of handles) {
    assert.ok(cleared.has(handle), `a ${ms} ms timer was not cleared`)
  }
}

describe('pathfinder goto timeouts', function () {
  it('keeps the old behaviour when no options are given', async () => {
    const bot = createBot()
    await withTimerSpy(async ({ handles }) => {
      const promise = goto(bot, GOAL)
      bot.emit('goal_reached', GOAL)
      await promise

      assert.strictEqual(handles.size, 0, 'goto should not schedule timers without options')
      assert.strictEqual(bot.stopCalls, 0)
      assertListenersCleaned(bot)
    })
  })

  it('resolves and clears its timers and listeners when the goal is reached', async () => {
    const bot = createBot()
    await withTimerSpy(async ({ handles, cleared }) => {
      const promise = goto(bot, GOAL, { timeout: 10000, stallTimeout: 5000 })
      bot.emit('goal_reached', GOAL)
      await promise

      assert.strictEqual(handles.size, 2)
      assertAllTimersCleared(handles, cleared)
      assert.strictEqual(bot.stopCalls, 0)
      assertListenersCleaned(bot)
    })
  })

  it('rejects with Timeout after the total timeout and stops pathfinding', async () => {
    const bot = createBot()
    const promise = goto(bot, GOAL, { timeout: 60 })

    await assert.rejects(promise, (err) => {
      assert.strictEqual(err.name, 'Timeout')
      assert.match(err.message, /60 ms/)
      return true
    })

    assert.strictEqual(bot.stopCalls, 1)
    assert.strictEqual(bot.pathfinder.goal, null)
    assertListenersCleaned(bot)

    // Late events and the stop's own path_stop must not settle the promise again or stop twice.
    bot.emit('goal_reached', GOAL)
    bot.emit('path_stop')
    await delay(20)
    assert.strictEqual(bot.stopCalls, 1)
  })

  it('rejects with StallTimeout when no progress is made', async () => {
    const bot = createBot()
    const promise = goto(bot, GOAL, { timeout: 5000, stallTimeout: 60 })

    await assert.rejects(promise, (err) => {
      assert.strictEqual(err.name, 'StallTimeout')
      assert.match(err.message, /60 ms/)
      return true
    })

    assert.strictEqual(bot.stopCalls, 1)
    assert.strictEqual(bot.pathfinder.goal, null)
    assertListenersCleaned(bot)
  })

  it('supports a stallTimeout without a total timeout', async () => {
    const bot = createBot()
    const promise = goto(bot, GOAL, { stallTimeout: 60 })

    await assert.rejects(promise, (err) => {
      assert.strictEqual(err.name, 'StallTimeout')
      return true
    })

    assert.strictEqual(bot.stopCalls, 1)
    assert.strictEqual(bot.pathfinder.goal, null)
    assertListenersCleaned(bot)
  })

  it('does not stall while the bot keeps moving toward the goal', async () => {
    const bot = createBot()
    const promise = goto(bot, GOAL, { timeout: 2000, stallTimeout: 150 })
    const outcome = promise.then(() => null, err => err)
    const mover = setInterval(() => {
      bot.entity.position = bot.entity.position.offset(0.2, 0, 0)
      bot.emit('physicsTick')
    }, 25)

    await delay(500)
    clearInterval(mover)
    bot.emit('goal_reached', GOAL)

    assert.strictEqual(await outcome, null)
    assert.strictEqual(bot.stopCalls, 0)
    assertListenersCleaned(bot)
  })

  it('counts sideways movement as progress for goals that ignore that axis', async () => {
    const bot = createBot()
    const goal = new GoalY(70)
    const promise = goto(bot, goal, { timeout: 2000, stallTimeout: 120 })
    const outcome = promise.then(() => null, err => err)
    const mover = setInterval(() => {
      bot.entity.position = bot.entity.position.offset(0.2, 0, 0)
      bot.emit('physicsTick')
    }, 25)

    await delay(400)
    clearInterval(mover)
    bot.emit('goal_reached', goal)

    assert.strictEqual(await outcome, null)
    assert.strictEqual(bot.stopCalls, 0)
    assertListenersCleaned(bot)
  })

  it('counts goal heuristic progress while the bot stands still', async () => {
    const bot = createBot()
    const target = { position: new Vec3(10.5, 64, 0.5) }
    const goal = new GoalFollow(target, 1)
    const promise = goto(bot, goal, { timeout: 2000, stallTimeout: 200 })
    const outcome = promise.then(() => null, err => err)

    await delay(100)
    // The followed entity walks closer; the bot itself does not move.
    target.position = new Vec3(2.5, 64, 0.5)
    goal.hasChanged()
    bot.emit('physicsTick')
    await delay(150) // past the original deadline, before the reset one
    bot.emit('goal_reached', goal)

    assert.strictEqual(await outcome, null)
    assert.strictEqual(bot.stopCalls, 0)
    assertListenersCleaned(bot)
  })

  it('does not count pathfinder replans as progress', async () => {
    const bot = createBot()
    const promise = goto(bot, GOAL, { timeout: 2000, stallTimeout: 80 })
    const replanner = setInterval(() => {
      bot.emit('path_update', { status: 'success', path: [{ x: 1, y: 64, z: 0 }] })
    }, 15)

    try {
      await assert.rejects(promise, (err) => {
        assert.strictEqual(err.name, 'StallTimeout')
        return true
      })
    } finally {
      clearInterval(replanner)
    }

    assert.strictEqual(bot.stopCalls, 1)
    assert.strictEqual(bot.pathfinder.goal, null)
    assertListenersCleaned(bot)
  })

  it('does not stall while the initial path search is still making progress', async () => {
    const bot = createBot()
    const promise = goto(bot, GOAL, { timeout: 2000, stallTimeout: 80 })
    const outcome = promise.then(() => null, err => err)
    const slicer = setInterval(() => {
      bot.emit('path_update', { status: 'partial', path: [] })
    }, 15)

    await delay(250) // more than three stall windows
    clearInterval(slicer)
    bot.emit('goal_reached', GOAL)

    assert.strictEqual(await outcome, null)
    assert.strictEqual(bot.stopCalls, 0)
    assertListenersCleaned(bot)
  })

  it('does not count time spent mining as a stall', async () => {
    const bot = createBot({ isMining: () => true })
    const promise = goto(bot, GOAL, { timeout: 2000, stallTimeout: 60 })
    const outcome = promise.then(() => null, err => err)

    await delay(140) // two stall windows with the bot standing still
    bot.emit('goal_reached', GOAL)

    assert.strictEqual(await outcome, null)
    assert.strictEqual(bot.stopCalls, 0)
    assertListenersCleaned(bot)
  })

  it('does not count time spent building as a stall', async () => {
    const bot = createBot({ isBuilding: () => true })
    const promise = goto(bot, GOAL, { timeout: 2000, stallTimeout: 60 })
    const outcome = promise.then(() => null, err => err)

    await delay(140) // two stall windows with the bot standing still
    bot.emit('goal_reached', GOAL)

    assert.strictEqual(await outcome, null)
    assert.strictEqual(bot.stopCalls, 0)
    assertListenersCleaned(bot)
  })

  it('lets in-place oscillation keep the stall timer alive, bounded by timeout', async () => {
    const bot = createBot()
    const promise = goto(bot, GOAL, { timeout: 250, stallTimeout: 80 })
    const jitter = setInterval(() => {
      // Both spots are in the same block, so the goal heuristic never improves; only movement resets the timer.
      const x = bot.entity.position.x < 0.5 ? 0.7 : 0.3
      bot.entity.position = new Vec3(x, 64, 0.5)
      bot.emit('physicsTick')
    }, 20)

    try {
      await assert.rejects(promise, (err) => {
        assert.strictEqual(err.name, 'Timeout')
        return true
      })
    } finally {
      clearInterval(jitter)
    }

    assert.strictEqual(bot.stopCalls, 1)
    assert.strictEqual(bot.pathfinder.goal, null)
    assertListenersCleaned(bot)
  })

  it('clears the watchdog when the goal is changed externally', async () => {
    const bot = createBot()
    await withTimerSpy(async ({ handles, cleared }) => {
      const promise = goto(bot, GOAL, { timeout: 5000, stallTimeout: 5000 })
      const replacement = new GoalBlock(20, 64, 0)
      bot.pathfinder.setGoal(replacement)

      await assert.rejects(promise, (err) => err.name === 'GoalChanged')

      assertAllTimersCleared(handles, cleared)
      assert.strictEqual(bot.stopCalls, 0)
      assert.strictEqual(bot.pathfinder.goal, replacement)
      assertListenersCleaned(bot)
    })
  })

  it('clears the watchdog when pathfinding is stopped externally', async () => {
    const bot = createBot()
    await withTimerSpy(async ({ handles, cleared }) => {
      const promise = goto(bot, GOAL, { timeout: 5000, stallTimeout: 5000 })
      bot.pathfinder.stop()

      await assert.rejects(promise, (err) => err.name === 'PathStopped')

      assertAllTimersCleared(handles, cleared)
      assert.strictEqual(bot.stopCalls, 1)
      assertListenersCleaned(bot)
    })
  })

  it('clears the watchdog when the pathfinder reports no path', async () => {
    const bot = createBot()
    await withTimerSpy(async ({ handles, cleared }) => {
      const promise = goto(bot, GOAL, { timeout: 5000, stallTimeout: 5000 })
      bot.emit('path_update', { status: 'noPath', path: [] })

      await assert.rejects(promise, (err) => err.name === 'NoPath')

      assertAllTimersCleared(handles, cleared)
      assert.strictEqual(bot.stopCalls, 0)
      assertListenersCleaned(bot)
    })
  })

  it('rejects invalid watchdog options without registering anything', async () => {
    const bot = createBot()

    await withTimerSpy(async ({ handles }) => {
      await assert.rejects(goto(bot, GOAL, { timeout: -1 }), (err) => {
        assert.ok(err instanceof TypeError)
        assert.match(err.message, /non-negative finite number/)
        return true
      })
      await assert.rejects(goto(bot, GOAL, { timeout: '100' }), /"timeout"/)
      await assert.rejects(goto(bot, GOAL, { stallTimeout: NaN }), /"stallTimeout"/)

      assert.strictEqual(handles.size, 0)
      assert.strictEqual(bot.stopCalls, 0)
      assertListenersCleaned(bot)
    })
  })

  it('keeps ignoring a legacy callback argument', async () => {
    const bot = createBot()
    const promise = goto(bot, GOAL, () => {
      throw new Error('callback should not be called')
    })
    bot.emit('goal_reached', GOAL)
    await promise
    assertListenersCleaned(bot)
  })

  it('forwards options through bot.pathfinder.goto', async () => {
    const bot = createPluginBot()
    assert.strictEqual(bot.listenerCount('physicsTick'), 1)

    await assert.rejects(
      bot.pathfinder.goto(GOAL, { timeout: 40, stallTimeout: 1000 }),
      (err) => err.name === 'Timeout'
    )

    assert.strictEqual(bot.pathfinder.goal, null)
    assert.strictEqual(bot.listenerCount('physicsTick'), 1)
    assert.strictEqual(bot.listenerCount('goal_reached'), 0)
    assert.strictEqual(bot.listenerCount('path_update'), 0)
    assert.strictEqual(bot.listenerCount('goal_updated'), 0)
    assert.strictEqual(bot.listenerCount('path_stop'), 0)
  })
})

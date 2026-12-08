/* eslint-env mocha */

const assert = require('assert')
const { EventEmitter } = require('events')
const { Vec3 } = require('vec3')
const { Movements, pathfinder, goals } = require('..')

function fixture (version = '1.21.4') {
  const registry = require('minecraft-data')(version)
  const Block = require('prismarine-block')(version)
  const blocks = new Map()
  const bot = new EventEmitter()
  bot.registry = registry
  bot.game = { minY: -64 }
  bot.entity = { position: new Vec3(0.5, 64, 0.5), effects: {}, onGround: true }
  bot.entities = {}
  bot.inventory = { items: () => [] }
  bot.blockAt = p => {
    const position = p.floored()
    const stateId = blocks.get(position.toString()) ?? registry.blocksByName.air.defaultState
    const b = Block.fromStateId(stateId, 0)
    b.position = position
    return b
  }
  function put (name, position, properties = {}) {
    const data = registry.blocksByName[name]
    for (let state = data.minStateId; state <= data.maxStateId; state++) {
      const b = Block.fromStateId(state, 0)
      if (Object.entries(properties).every(([key, value]) => b.getProperties()[key] === value)) {
        blocks.set(position.toString(), state)
        return
      }
    }
    throw new Error(`No matching state for ${name}`)
  }
  const movements = new Movements(bot)
  // Vines are climbed: they are not among the climbables unless added.
  movements.climbables.add(registry.blocksByName.vine.id)
  return { bot, put, movements }
}

// A tower of stone at x = 0 with its top at y = 63, so the bot stands on it at y = 64, and the ground at y = 50
// beside it. With `vines`, a column of them hangs on the tower's east face at x = 1, from y = `from` down to
// y = `to`.
function tower ({ vines = false, from = 63, to = 51 } = {}) {
  const { put, movements } = fixture()
  for (let y = 50; y <= 63; y++) put('stone', new Vec3(0, y, 0))
  for (let x = -2; x <= 4; x++) put('stone', new Vec3(x, 50, 0))
  if (vines) for (let y = to; y <= from; y++) put('vine', new Vec3(1, y, 0), { west: true })
  return movements
}

function dropsEast (movements) {
  const neighbors = []
  movements.getMoveDropDown({ x: 0, y: 64, z: 0, remainingBlocks: 0 }, { x: 1, z: 0 }, neighbors)
  return neighbors.map(n => `${n.x},${n.y},${n.z}`)
}

describe('dropping down past vines', function () {
  it('a drop of thirteen blocks onto bare ground is no move', function () {
    assert.deepStrictEqual(dropsEast(tower()), [])
  })

  it('vines down the face, from the top to the ground, are a way down', function () {
    assert.deepStrictEqual(dropsEast(tower({ vines: true })), ['1,51,0'])
  })

  it('the slide down vines costs more the longer it is', function () {
    const neighbors = []
    tower({ vines: true }).getMoveDropDown({ x: 0, y: 64, z: 0, remainingBlocks: 0 }, { x: 1, z: 0 }, neighbors)
    // Thirteen blocks down, four of them an ordinary drop
    assert.strictEqual(neighbors[0].cost, 1 + 13 - 4)
  })

  it('vines that end within a drop of the ground are a way down', function () {
    assert.deepStrictEqual(dropsEast(tower({ vines: true, to: 54 })), ['1,51,0'])
  })

  it('vines that end high above the ground are no way down', function () {
    assert.deepStrictEqual(dropsEast(tower({ vines: true, to: 58 })), [])
  })

  it('vines that begin far below the top are no way down', function () {
    assert.deepStrictEqual(dropsEast(tower({ vines: true, from: 57 })), [])
  })

  it('vines that are not climbables are no way down', function () {
    const movements = tower({ vines: true })
    movements.climbables.delete(movements.bot.registry.blocksByName.vine.id)
    assert.deepStrictEqual(dropsEast(movements), [])
  })

  it('a short drop onto ground is unchanged', function () {
    const { put, movements } = fixture()
    put('stone', new Vec3(0, 63, 0))
    put('stone', new Vec3(1, 60, 0))
    const neighbors = []
    movements.getMoveDropDown({ x: 0, y: 64, z: 0, remainingBlocks: 0 }, { x: 1, z: 0 }, neighbors)
    assert.deepStrictEqual(neighbors.map(n => `${n.x},${n.y},${n.z}`), ['1,61,0'])
  })
})

// The real pathfinder walking the tower's bot along a given path, with no server behind it: the physics reaches
// the next node of any straight walk, so a sprint is never ruled out by the simulation.
function walker (path, { vines = false } = {}) {
  const { bot, put } = fixture()
  for (let y = 50; y <= 63; y++) put('stone', new Vec3(0, y, 0))
  for (let x = -2; x <= 4; x++) put('stone', new Vec3(x, 50, 0))
  if (vines) for (let y = 51; y <= 63; y++) put('vine', new Vec3(1, y, 0), { west: true })
  else put('stone', new Vec3(1, 60, 0))
  bot.version = '1.21.4'
  bot.entity = { position: new Vec3(0.5, 64, 0.5), velocity: new Vec3(0, 0, 0), onGround: true, effects: {}, attributes: {}, yaw: 0, pitch: 0 }
  bot.inventory = { items: () => [], slots: [] }
  bot.game = { gameMode: 'survival', minY: -64, height: 384 }
  bot.controlState = {}
  bot.setControlState = (control, state) => { bot.controlState[control] = state }
  bot.getControlState = (control) => bot.controlState[control] === true
  bot.clearControlStates = () => { bot.controlState = {} }
  bot.lookAt = async () => {}
  bot.look = async (yaw) => { bot.lookedAt = yaw }
  bot.physics = { simulatePlayer: (state) => { state.pos = path[0].clone(); state.onGround = true } }
  pathfinder(bot)
  bot.pathfinder.movements.climbables.add(bot.registry.blocksByName.vine.id)
  bot.pathfinder.getPathTo = () => ({ status: 'success', path })
  return bot
}

const pathNode = (x, y, z) => Object.assign(new Vec3(x, y, z), { toBreak: [], toPlace: [] })

describe('stepping off onto vines', function () {
  it('walks off the top onto a column of vines, without sprinting or jumping', function () {
    const bot = walker([pathNode(1.5, 51, 0.5)], { vines: true })
    bot.pathfinder.setGoal(new goals.GoalBlock(1, 51, 0))
    bot.emit('physicsTick')
    assert.ok(bot.getControlState('forward'), 'the bot walks toward the vines')
    assert.ok(!bot.getControlState('sprint'), 'the bot does not sprint off the top')
    assert.ok(!bot.getControlState('jump'), 'the bot does not jump off the top')
  })

  // In the air over the column, sliding down it: a fall in the vines keeps its speed sideways for a while.
  function sliding (bot, x, velocityX) {
    bot.entity.position = new Vec3(x, 60, 0.5)
    bot.entity.velocity = new Vec3(velocityX, -0.15, 0)
    bot.entity.onGround = false
    bot.emit('physicsTick')
  }

  it('in the air over the column, heading out of it, steers back for the middle', function () {
    const bot = walker([pathNode(1.5, 51, 0.5)], { vines: true })
    bot.pathfinder.setGoal(new goals.GoalBlock(1, 51, 0))
    bot.emit('physicsTick')
    sliding(bot, 1.4, 0.12)
    assert.ok(bot.getControlState('forward'), 'the bot presses to slow itself')
    assert.ok(Math.abs(bot.lookedAt - Math.PI / 2) < 0.01, `the bot heads back west, for the middle: yaw ${bot.lookedAt}`)
  })

  it('in the air over the column, coming to rest near the wall the vines hang on, lets go of the keys', function () {
    const bot = walker([pathNode(1.5, 51, 0.5)], { vines: true })
    bot.pathfinder.setGoal(new goals.GoalBlock(1, 51, 0))
    bot.emit('physicsTick')
    sliding(bot, 1.38, 0.002)
    assert.ok(!bot.getControlState('forward'), 'the bot lets itself slide down')
  })

  it('in the air over the middle of the column, keeps to the side of the wall the vines hang on', function () {
    const bot = walker([pathNode(1.5, 51, 0.5)], { vines: true })
    bot.pathfinder.setGoal(new goals.GoalBlock(1, 51, 0))
    bot.emit('physicsTick')
    sliding(bot, 1.5, 0)
    assert.ok(bot.getControlState('forward'), 'the bot moves over')
    assert.ok(Math.abs(bot.lookedAt - Math.PI / 2) < 0.01, `the bot heads west, toward the tower: yaw ${bot.lookedAt}`)
  })

  it('on the top, coming up on the edge fast, slows for it', function () {
    const bot = walker([pathNode(1.5, 51, 0.5)], { vines: true })
    bot.pathfinder.setGoal(new goals.GoalBlock(1, 51, 0))
    bot.entity.position = new Vec3(0.9, 64, 0.5)
    bot.entity.velocity = new Vec3(0.3, 0, 0)
    bot.emit('physicsTick')
    assert.ok(Math.abs(bot.lookedAt - Math.PI / 2) < 0.01, `the bot presses back from the edge: yaw ${bot.lookedAt}`)
  })

  it('walks, without sprinting, to the step before a drop onto vines', function () {
    // A ledge west of the tower's top, so the walk crosses the top to the edge before it steps off.
    const bot = walker([pathNode(0.5, 64, 0.5), pathNode(1.5, 51, 0.5)], { vines: true })
    bot.entity.position = new Vec3(-1.5, 64, 0.5)
    bot.pathfinder.setGoal(new goals.GoalBlock(1, 51, 0))
    bot.emit('physicsTick')
    assert.ok(bot.getControlState('forward'), 'the bot walks to the edge')
    assert.ok(!bot.getControlState('sprint'), 'the bot does not sprint to the edge')
  })

  it('still sprints off the top onto ground', function () {
    const bot = walker([pathNode(1.5, 61, 0.5)])
    bot.pathfinder.setGoal(new goals.GoalBlock(1, 61, 0))
    bot.emit('physicsTick')
    assert.ok(bot.getControlState('forward') && bot.getControlState('sprint'), 'the bot sprints to a plain drop')
  })
})

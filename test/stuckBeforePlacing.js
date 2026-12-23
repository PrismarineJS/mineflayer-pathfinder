/* eslint-env mocha */

const assert = require('assert')
const { EventEmitter } = require('events')
const { Vec3 } = require('vec3')
const { pathfinder, goals } = require('mineflayer-pathfinder')

const node = (x, y, z, toPlace = []) => Object.assign(new Vec3(x, y, z), { toBreak: [], toPlace })

// Bridging east from the block under the bot: it has to back up to the east edge first
const bridge = () => [node(1.5, 64, 0.5, [{ x: 0, y: 63, z: 0, dx: 1, dy: 0, dz: 0 }])]
// A block under the bot, placed at the top of a jump
const pillar = (x = 0) => [node(x + 0.5, 65, 0.5, [{ x, y: 63, z: 0, dx: 0, dy: 1, dz: 0, jump: true }])]

// The real pathfinder on a bot that stays where it is whatever keys it holds, unless the test moves it. The clock
// is the test's: a tick is 50 ms.
function createBot (path) {
  const bot = new EventEmitter()
  bot.version = '1.16.5'
  bot.registry = require('minecraft-data')(bot.version)
  bot.entity = { position: new Vec3(0.5, 64, 0.5), velocity: new Vec3(0, 0, 0), onGround: true, effects: {}, attributes: {}, yaw: 0, pitch: 0 }
  bot.inventory = { items: () => [], slots: [] }
  bot.game = { gameMode: 'survival', minY: 0, height: 256 }
  bot.controlState = {}
  bot.setControlState = (control, state) => { bot.controlState[control] = state }
  bot.clearControlStates = () => { bot.controlState = {} }
  bot.blockAt = pos => pos.y < 64 ? { name: 'stone', boundingBox: 'block' } : { name: 'air', boundingBox: 'empty' }
  bot.lookAt = async () => {}
  bot.look = async () => {}
  bot.equip = async () => {}
  bot.physics = { simulatePlayer: () => {} }
  bot.resets = []
  bot.on('path_reset', reason => bot.resets.push(reason))
  pathfinder(bot)
  bot.pathfinder.movements.getScaffoldingItem = () => ({ name: 'dirt' })
  bot.pathfinder.getPathTo = () => ({ status: 'success', path: bot.resets.length ? [] : path })
  return bot
}

describe('getting to where a block is placed from', () => {
  const realNow = performance.now
  let clock
  beforeEach(() => {
    clock = 0
    performance.now = () => clock
  })
  afterEach(() => { performance.now = realNow })

  async function ticks (bot, count) {
    for (let i = 0; i < count; i++) {
      clock += 50
      bot.emit('physicsTick')
      await new Promise(resolve => setImmediate(resolve))
    }
  }

  it('is stuck when the bot can\'t back up to the edge', async () => {
    const bot = createBot(bridge())
    bot.pathfinder.LOSWhenPlacingBlocks = true
    bot.placeBlock = () => assert.fail('nothing to place from here')
    bot.pathfinder.setGoal(new goals.GoalBlock(3, 64, 0))
    await ticks(bot, 40)
    assert.strictEqual(bot.controlState.back, true, 'not backing up to the edge')
    assert.deepStrictEqual(bot.resets, [])
    await ticks(bot, 60)
    assert.deepStrictEqual(bot.resets, ['stuck'])
    assert.ok(!bot.controlState.back && !bot.controlState.sneak, 'still backing up')
  })

  it('is stuck when the bot can\'t jump high enough to build under itself', async () => {
    const bot = createBot(pillar())
    bot.placeBlock = () => assert.fail('nothing to place from here')
    bot.pathfinder.setGoal(new goals.GoalBlock(0, 70, 0))
    await ticks(bot, 40)
    assert.strictEqual(bot.controlState.jump, true, 'not jumping')
    assert.deepStrictEqual(bot.resets, [])
    await ticks(bot, 60)
    assert.deepStrictEqual(bot.resets, ['stuck'])
    assert.ok(!bot.controlState.jump, 'still jumping')
  })

  it('is stuck when the bot was knocked out of the column it builds in and can\'t get back', async () => {
    const bot = createBot(pillar(1))
    bot.placeBlock = () => assert.fail('nothing to place from here')
    bot.pathfinder.setGoal(new goals.GoalBlock(1, 70, 0))
    await ticks(bot, 40)
    assert.deepStrictEqual(bot.resets, [])
    await ticks(bot, 60)
    assert.deepStrictEqual(bot.resets, ['stuck'])
  })

  it('is over once the block is placed: a slow answer is waited for', async () => {
    const bot = createBot(pillar())
    let answer
    bot.placeBlock = () => new Promise(resolve => { answer = resolve })
    bot.pathfinder.setGoal(new goals.GoalBlock(0, 70, 0))
    await ticks(bot, 10)
    bot.entity.position = new Vec3(0.5, 65.2, 0.5)
    await ticks(bot, 5)
    assert.ok(answer, 'nothing placed at the top of the jump')
    bot.entity.position = new Vec3(0.5, 64, 0.5)
    await ticks(bot, 90)
    assert.deepStrictEqual(bot.resets, [])
    answer()
    await ticks(bot, 5)
    assert.deepStrictEqual(bot.resets, [])
  })
})

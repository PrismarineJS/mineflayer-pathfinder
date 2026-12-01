/* eslint-env mocha */

const assert = require('assert')
const { EventEmitter } = require('events')
const { Vec3 } = require('vec3')
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder')

const version = '1.16.5'
const registry = require('minecraft-data')(version)
const Block = require('prismarine-block')(registry)

// A one block wide corridor east along z = 0: stone floor at y = 63, stone walls at z = -1 and 1.
// Stone set in the corridor at x = 4 (feet and head) has to be dug.
function corridor () {
  const blocks = new Map()
  const set = (x, y, z, name) => blocks.set(`${x},${y},${z}`, registry.blocksByName[name].defaultState)
  for (let x = -2; x <= 12; x++) {
    set(x, 63, 0, 'stone')
    for (const y of [64, 65]) {
      set(x, y, -1, 'stone')
      set(x, y, 1, 'stone')
    }
    set(x, 66, 0, 'stone')
  }
  set(4, 64, 0, 'stone')
  set(4, 65, 0, 'stone')
  return (pos) => {
    const p = pos.floored()
    const block = Block.fromStateId(blocks.get(`${p.x},${p.y},${p.z}`) ?? registry.blocksByName.air.defaultState, 0)
    block.position = p
    return block
  }
}

// The real pathfinder and Movements on a bot with no server behind it
function createBot () {
  const bot = new EventEmitter()
  bot.version = version
  bot.registry = registry
  bot.entity = { position: new Vec3(0.5, 64, 0.5), velocity: new Vec3(0, 0, 0), onGround: true, effects: {}, attributes: {}, yaw: 0, pitch: 0 }
  bot.entities = {}
  bot.inventory = { items: () => [], slots: [] }
  bot.game = { gameMode: 'survival', minY: 0, height: 256 }
  bot.controlState = {}
  bot.setControlState = (control, state) => { bot.controlState[control] = state }
  bot.clearControlStates = () => { bot.controlState = {} }
  bot.blockAt = corridor()
  pathfinder(bot)
  const movements = new Movements(bot)
  movements.allowParkour = false
  movements.allowSprinting = false
  bot.pathfinder.setMovements(movements)
  return bot
}

describe('postProcessPath', () => {
  it('centres the nodes after a node that digs', () => {
    const bot = createBot()
    const { status, path } = bot.pathfinder.getPathTo(bot.pathfinder.movements, new goals.GoalBlock(8, 64, 0))
    assert.strictEqual(status, 'success')
    const dig = path.findIndex(n => n.toBreak.length > 0)
    assert.ok(dig >= 0, 'no node digs')
    assert.deepStrictEqual(path.map(n => n.toBreak.length), [0, 0, 0, 2, 0, 0, 0, 0])
    for (const n of path) {
      assert.deepStrictEqual([n.x, n.y, n.z], [Math.floor(n.x) + 0.5, 64, 0.5], `node ${path.indexOf(n)} at ${n.x}, ${n.y}, ${n.z}`)
    }
  })

  it('centres the nodes on a path that does not dig', () => {
    const bot = createBot()
    const { path } = bot.pathfinder.getPathTo(bot.pathfinder.movements, new goals.GoalBlock(3, 64, 0))
    assert.deepStrictEqual(path.map(n => [n.x, n.y, n.z]), [[1.5, 64, 0.5], [2.5, 64, 0.5], [3.5, 64, 0.5]])
  })
})

/* eslint-env mocha */

const assert = require('assert')
const { EventEmitter } = require('events')
const { Vec3 } = require('vec3')
const { pathfinder } = require('../index')

// A bot with a goal whose search has found no route to walk yet, as one still running after its first tick.
// No server and no world: every block is air, and the search is replaced by one that returns no steps.
function searchingBot () {
  const bot = new EventEmitter()
  bot.registry = require('prismarine-registry')('1.20.4')
  bot.version = bot.registry.version.minecraftVersion
  bot.entity = { position: new Vec3(10.5, 64, 3.5), velocity: new Vec3(0, 0, 0), onGround: true }
  bot.blockAt = pos => ({ position: pos.floored(), boundingBox: 'empty', name: 'air', type: 0 })
  const held = new Set()
  bot.clearControlStates = () => held.clear()
  bot.setControlState = (control, state) => { if (state) held.add(control); else held.delete(control) }
  bot.getControlState = control => held.has(control)
  pathfinder(bot)
  bot.pathfinder.getPathTo = () => ({ status: 'partial', path: [] })
  bot.pathfinder.setMovements({ climbables: new Set(), clearCollisionIndex: () => {} })
  return { bot, held }
}

const goal = { isValid: () => true, hasChanged: () => false, isEnd: () => false }

describe('a bot with a goal and no route to walk', function () {
  it('lets go of the keys a route before it left held', function () {
    const { bot, held } = searchingBot()
    bot.pathfinder.setGoal(goal)
    for (const control of ['forward', 'sprint', 'left', 'jump']) bot.setControlState(control, true)
    bot.emit('physicsTick')
    assert.deepStrictEqual([...held], [])
  })

  it('keeps swimming up while it waits', function () {
    const { bot, held } = searchingBot()
    bot.entity.isInWater = true
    bot.pathfinder.setGoal(goal)
    for (const control of ['forward', 'sprint', 'jump']) bot.setControlState(control, true)
    bot.emit('physicsTick')
    assert.deepStrictEqual([...held], ['jump'])
  })

  it('leaves the keys alone when it has no goal', function () {
    const { bot, held } = searchingBot()
    for (const control of ['forward', 'sprint']) bot.setControlState(control, true)
    bot.emit('physicsTick')
    assert.deepStrictEqual([...held], ['forward', 'sprint'])
  })
})

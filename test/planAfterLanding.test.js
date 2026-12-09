/* eslint-env mocha */

const assert = require('assert')
const { EventEmitter } = require('events')
const { Vec3 } = require('vec3')
const { pathfinder } = require('../index')

// A bot in the air over nothing, as a bot building a pillar is at the top of its jump when the block it placed
// under itself does not take. No server and no world: every block is air, and the search is replaced by one that
// only counts how often it is asked for a path.
function jumpingBot () {
  const bot = new EventEmitter()
  bot.registry = require('prismarine-registry')('1.20.4')
  bot.version = bot.registry.version.minecraftVersion
  bot.entity = { position: new Vec3(10.5, 64.001, 3.5), velocity: new Vec3(0, 0.1, 0), onGround: false }
  bot.blockAt = pos => ({ position: pos.floored(), boundingBox: 'empty', name: 'air', type: 0 })
  bot.clearControlStates = () => {}
  bot.setControlState = () => {}
  bot.getControlState = () => false
  pathfinder(bot)
  const searches = []
  bot.pathfinder.getPathTo = () => {
    searches.push(bot.entity.position.clone())
    return { status: 'noPath', path: [] }
  }
  bot.pathfinder.setMovements({ climbables: new Set(), clearCollisionIndex: () => {} })
  bot.pathfinder.setGoal({ isValid: () => true, hasChanged: () => false, isEnd: () => false })
  return { bot, searches }
}

describe('a path planned again in the air', function () {
  it('waits for the bot to land, and is planned from where it stands', function () {
    const { bot, searches } = jumpingBot()
    bot.emit('physicsTick')
    bot.emit('physicsTick')
    assert.strictEqual(searches.length, 0, 'no search from mid-air')
    bot.entity.position = new Vec3(10.5, 64, 3.5)
    bot.entity.onGround = true
    bot.emit('physicsTick')
    assert.strictEqual(searches.length, 1, 'one search once it stands')
    assert.strictEqual(searches[0].y, 64)
  })

  it('is planned at once for a bot swimming', function () {
    const { bot, searches } = jumpingBot()
    bot.entity.isInWater = true
    bot.emit('physicsTick')
    assert.strictEqual(searches.length, 1)
  })

  it('is planned anyway when the bot has not landed after a while', function () {
    const { bot, searches } = jumpingBot()
    const realNow = performance.now
    let now = realNow.call(performance)
    performance.now = () => now
    try {
      bot.emit('physicsTick')
      assert.strictEqual(searches.length, 0)
      now += 2500
      bot.emit('physicsTick')
      assert.strictEqual(searches.length, 1)
    } finally {
      performance.now = realNow
    }
  })
})

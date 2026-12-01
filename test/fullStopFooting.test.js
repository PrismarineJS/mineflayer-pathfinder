/* eslint-env mocha */

const assert = require('assert')
const { EventEmitter } = require('events')
const { Vec3 } = require('vec3')
const { pathfinder } = require('../index')

// A bot standing 0.3 of a block off the middle of its block, on Java, over a world of one stone block. No
// server: the pathfinder is only asked to stop.
function standingBot (stone) {
  const bot = new EventEmitter()
  bot.registry = require('prismarine-registry')('1.20.4')
  bot.version = bot.registry.version.minecraftVersion
  bot.entity = { position: new Vec3(10.8, 64, 3.2), velocity: new Vec3(0.1, 0, -0.1), onGround: true }
  bot.blockAt = pos => {
    const solid = pos.floored().equals(stone)
    return { position: pos.floored(), boundingBox: solid ? 'block' : 'empty', name: solid ? 'stone' : 'air' }
  }
  bot.clearControlStates = () => {}
  bot.setControlState = () => {}
  pathfinder(bot)
  return bot
}

// A goal that is no longer valid makes the pathfinder stop on the next tick, which ends with fullStop().
function stopOnNextTick (bot) {
  bot.pathfinder.setGoal({ isValid: () => false, hasChanged: () => false, isEnd: () => false })
  bot.emit('physicsTick')
}

describe('fullStop', function () {
  it('moves the bot to the middle of its block when there is ground under it', function () {
    const bot = standingBot(new Vec3(10, 63, 3))
    stopOnNextTick(bot)
    assert.strictEqual(bot.entity.position.x, 10.5)
    assert.strictEqual(bot.entity.position.z, 3.5)
    assert.strictEqual(bot.entity.velocity.x, 0)
    assert.strictEqual(bot.entity.velocity.z, 0)
  })

  it('leaves a bot held up by the block beside it where it is, so that it does not fall', function () {
    // The bot sneaked out over the rim of the stone block at x 11 to place a block beyond it: the middle of its
    // own block is over air.
    const bot = standingBot(new Vec3(11, 63, 3))
    stopOnNextTick(bot)
    assert.strictEqual(bot.entity.position.x, 10.8)
    assert.strictEqual(bot.entity.position.z, 3.2)
    assert.strictEqual(bot.entity.velocity.x, 0, 'it still stops')
    assert.strictEqual(bot.entity.velocity.z, 0)
  })
})

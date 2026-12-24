/* eslint-env mocha */

const assert = require('assert')
const { EventEmitter } = require('events')
const { Vec3 } = require('vec3')
const { Physics, PlayerState } = require('prismarine-physics')
const { pathfinder, goals } = require('mineflayer-pathfinder')

const VERSION = '1.21.4'

// A bot at the bottom of a shaft one block wide in a block of stone, with a ladder up its south wall (z = 1) from the
// floor at y = 60 to `top`. The stone goes up to y = 65, so the floor above is at y = 66. The bot has the game's own
// physics and no server, and the clock is the test's: a tick is 50 ms. It turns its head by up to `turn` a tick.
function shaft (top, turn) {
  const registry = require('minecraft-data')(VERSION)
  const Block = require('prismarine-block')(VERSION)
  const ladder = Block.fromProperties('ladder', { facing: 'north', waterlogged: false }, 0).stateId
  const world = {
    getBlock (pos) {
      const at = pos.floored()
      let state = at.y <= 65 ? registry.blocksByName.stone.defaultState : 0
      if (at.x === 0 && at.z === 0 && at.y >= 60) state = at.y <= top ? ladder : 0
      const b = Block.fromStateId(state, 0)
      b.position = at
      return b
    }
  }
  const bot = new EventEmitter()
  bot.setMaxListeners(0)
  Object.assign(bot, {
    version: VERSION,
    registry,
    game: { gameMode: 'survival', minY: 0, height: 256 },
    inventory: { items: () => [], slots: [] },
    entities: {},
    jumpTicks: 0,
    jumpQueued: false,
    fireworkRocketDuration: 0,
    controlState: {},
    physics: Physics(registry, world),
    entity: {
      position: new Vec3(0.5, 60, 0.5),
      velocity: new Vec3(0, 0, 0),
      yaw: 0,
      pitch: 0,
      height: 1.8,
      onGround: true,
      isInWater: false,
      isInLava: false,
      isInWeb: false,
      isCollidedHorizontally: false,
      isCollidedVertically: false,
      elytraFlying: false,
      effects: {},
      attributes: {}
    }
  })
  bot.blockAt = pos => world.getBlock(pos)
  bot.setControlState = (control, state) => { bot.controlState[control] = state }
  bot.getControlState = control => bot.controlState[control] === true
  bot.clearControlStates = () => {
    for (const control of ['forward', 'back', 'left', 'right', 'jump', 'sprint', 'sneak']) bot.controlState[control] = false
  }
  bot.clearControlStates()
  let facing = 0
  bot.look = async yaw => { facing = yaw }
  bot.lookAt = async () => {}
  pathfinder(bot)
  bot.pathfinder.movements.canDig = false
  bot.on('physicsTick', () => {
    const left = Math.atan2(Math.sin(facing - bot.entity.yaw), Math.cos(facing - bot.entity.yaw))
    bot.entity.yaw += Math.sign(left) * Math.min(turn, Math.abs(left))
    const state = new PlayerState(bot, { ...bot.controlState })
    bot.physics.simulatePlayer(state, world).apply(bot)
  })
  return bot
}

describe('climbing out of a ladder shaft', () => {
  const realNow = performance.now
  let clock
  beforeEach(() => {
    clock = 0
    performance.now = () => (clock += 0.02)
  })
  afterEach(() => { performance.now = realNow })

  for (const [what, top] of [['to the floor above', 65], ['to a block under the floor above', 64]]) {
    for (const [how, turn] of [['at once', Math.PI], ['half a circle a second', Math.PI / 20]]) {
      it(`gets out onto the floor by a ladder ${what}, turning ${how}`, async () => {
        const bot = shaft(top, turn)
        const resets = []
        bot.on('path_reset', reason => resets.push(reason))
        const goal = new goals.GoalBlock(2, 66, 0)
        bot.pathfinder.setGoal(goal)
        for (let tick = 0; tick < 200 && bot.pathfinder.goal; tick++) {
          clock = (tick + 1) * 50
          bot.emit('physicsTick')
          await new Promise(resolve => setImmediate(resolve))
        }
        assert.deepStrictEqual(resets, [])
        assert.ok(goal.isEnd(bot.entity.position.floored()), `the bot is at ${bot.entity.position}`)
      })
    }
  }
})

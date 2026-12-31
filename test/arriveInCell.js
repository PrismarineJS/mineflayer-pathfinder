/* eslint-env mocha */

const assert = require('assert')
const { EventEmitter } = require('events')
const { Vec3 } = require('vec3')
const { Physics, PlayerState } = require('prismarine-physics')
const { pathfinder, goals } = require('mineflayer-pathfinder')

const VERSION = '1.21.4'

// A bot at the east end of a bed that lies on a floor at y = 60, its foot at x = -1 and its head at x = 0. The bot has the
// game's own physics and no server, and the clock is the test's: a tick is 50 ms.
function onBed (x) {
  const registry = require('minecraft-data')(VERSION)
  const Block = require('prismarine-block')(VERSION)
  const bed = part => Block.fromProperties('white_bed', { facing: 'east', part, occupied: false }, 0).stateId
  const world = {
    getBlock (pos) {
      const at = pos.floored()
      let state = at.y < 60 ? registry.blocksByName.stone.defaultState : 0
      if (at.y === 60 && at.z === 0 && (at.x === -1 || at.x === 0)) state = bed(at.x === 0 ? 'head' : 'foot')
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
      position: new Vec3(x, 60.5625, 0.5),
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
  bot.look = async yaw => { bot.entity.yaw = yaw }
  bot.lookAt = async () => {}
  pathfinder(bot)
  bot.pathfinder.movements.canDig = false
  bot.on('physicsTick', () => {
    const state = new PlayerState(bot, { ...bot.controlState })
    bot.physics.simulatePlayer(state, world).apply(bot)
  })
  return bot
}

describe('arriving at the end of a route', () => {
  const realNow = performance.now
  let clock
  beforeEach(() => {
    clock = 0
    performance.now = () => (clock += 0.02)
  })
  afterEach(() => { performance.now = realNow })

  // The spot to stand on at a bed's head is not the middle of the cell, but nearer to one side of it. A bot on the edge of the
  // bed is close to that spot, and its middle is over the next cell. (A route counts who stands on a bed as in the cell above.)
  for (const x of [1.03, 1.07, 1.2]) {
    it(`ends in the goal's cell, from x = ${x}`, async () => {
      const bot = onBed(x)
      let searches = 0
      bot.on('path_update', () => searches++)
      bot.pathfinder.setGoal(new goals.GoalBlock(0, 61, 0))
      for (let tick = 0; tick < 60 && bot.pathfinder.goal; tick++) {
        clock = (tick + 1) * 50
        bot.emit('physicsTick')
        await new Promise(resolve => setImmediate(resolve))
      }
      assert.strictEqual(bot.pathfinder.goal, null, `the bot is at ${bot.entity.position} after ${searches} searches`)
      assert.strictEqual(Math.floor(bot.entity.position.x), 0)
      assert.ok(searches <= 1, `${searches} searches`)
    })
  }
})

/* eslint-env mocha */

const assert = require('assert')
const { EventEmitter } = require('events')
const { Vec3 } = require('vec3')
const { Physics, PlayerState } = require('prismarine-physics')
const { pathfinder, goals } = require('mineflayer-pathfinder')

const VERSION = '1.21.4'

const WALLS = { north: [0, 1], south: [0, -1], west: [1, 0], east: [-1, 0] } // from the ladder, by the way it faces

// A bot on a floor at y = 60, one block beside a ladder that hangs on a wall and goes up from the floor to y = 64. The bot
// has the game's own physics and no server, and the clock is the test's: a tick is 50 ms. It turns its head by up to
// `turn` a tick.
function besideLadder (faces, from, turn) {
  const registry = require('minecraft-data')(VERSION)
  const Block = require('prismarine-block')(VERSION)
  const ladder = Block.fromProperties('ladder', { facing: faces, waterlogged: false }, 0).stateId
  const world = {
    getBlock (pos) {
      const at = pos.floored()
      let state = (at.y < 60 || (at.x === WALLS[faces][0] && at.z === WALLS[faces][1] && at.y <= 64)) ? registry.blocksByName.stone.defaultState : 0
      if (at.x === 0 && at.z === 0 && at.y >= 60) state = at.y <= 64 ? ladder : 0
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
      position: new Vec3(0.5 + from[0], 60, 0.5 + from[1]),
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

describe('stepping onto a ladder from beside it', () => {
  const realNow = performance.now
  let clock
  beforeEach(() => {
    clock = 0
    performance.now = () => (clock += 0.02)
  })
  afterEach(() => { performance.now = realNow })

  for (const faces of Object.keys(WALLS)) {
    for (const [side, from] of Object.entries({ east: [1, 0], west: [-1, 0], south: [0, 1], north: [0, -1] })) {
      if (from[0] === WALLS[faces][0] && from[1] === WALLS[faces][1]) continue // the wall is there
      it(`climbs one that faces ${faces} from its ${side} side`, async () => {
        const bot = besideLadder(faces, from, Math.PI / 5)
        const resets = []
        bot.on('path_reset', reason => resets.push(reason))
        const goal = new goals.GoalBlock(0, 64, 0)
        bot.pathfinder.setGoal(goal)
        for (let tick = 0; tick < 200 && bot.pathfinder.goal; tick++) {
          clock = (tick + 1) * 50
          bot.emit('physicsTick')
          await new Promise(resolve => setImmediate(resolve))
        }
        assert.deepStrictEqual(resets, [])
        assert.ok(bot.entity.position.y > 63.5, `the bot is at ${bot.entity.position}`)
      })
    }
  }
})

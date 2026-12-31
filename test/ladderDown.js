/* eslint-env mocha */

const assert = require('assert')
const { EventEmitter } = require('events')
const { Vec3 } = require('vec3')
const { Physics, PlayerState } = require('prismarine-physics')
const { pathfinder, goals } = require('mineflayer-pathfinder')

const VERSION = '1.21.4'
const WALLS = { north: [0, 1], south: [0, -1], west: [1, 0], east: [-1, 0] } // from the ladder, by the way it faces

// A bot upstairs in a house: a floor at y = 60, one over it at y = 65 with a hole one block wide, and in the hole a ladder
// that goes down along the wall. The bot has the game's own physics and no server, and the clock is the test's: a tick is
// 50 ms. It turns its head by up to `turn` a tick.
function upstairs (faces, from, turn) {
  const registry = require('minecraft-data')(VERSION)
  const Block = require('prismarine-block')(VERSION)
  const ladder = Block.fromProperties('ladder', { facing: faces, waterlogged: false }, 0).stateId
  const [wx, wz] = WALLS[faces]
  const isStone = ({ x, y, z }) => y === 59 || y === 64 || (y > 59 && x * wx + z * wz === 1)
  const world = {
    getBlock (pos) {
      const at = pos.floored()
      let state = isStone(at) ? registry.blocksByName.stone.defaultState : 0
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
      position: new Vec3(from[0], 65, from[1]),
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

describe('going down a ladder from the floor above', () => {
  const realNow = performance.now
  let clock
  beforeEach(() => {
    clock = 0
    performance.now = () => (clock += 0.02)
  })
  afterEach(() => { performance.now = realNow })

  // Out into the room, and along the wall either way, for a ladder that faces south; turned for the others.
  const STARTS = [[0.5, 2.5], [0.3, 1.5], [0.5, 4.3], [2.5, 0.5], [3.7, 0.4], [-1.5, 0.6], [2.5, 2.5], [-2.6, 3.4], [0.31, 0.31], [0.5, 0.35]]
  const TURNS = { south: (x, z) => [x, z], north: (x, z) => [1 - x, 1 - z], east: (x, z) => [z, 1 - x], west: (x, z) => [1 - z, x] }
  for (const faces of Object.keys(WALLS)) {
    for (const start of STARTS) {
      const from = TURNS[faces](...start)
      it(`climbs down one that faces ${faces} from ${from.map(n => n.toFixed(2)).join(', ')}`, async () => {
        const bot = upstairs(faces, from, Math.PI / 5)
        const resets = []
        bot.on('path_reset', reason => resets.push(reason))
        const [wx, wz] = WALLS[faces]
        const goal = new goals.GoalBlock(-3 * wx, 60, -3 * wz)
        bot.pathfinder.setGoal(goal)
        for (let tick = 0; tick < 300 && bot.pathfinder.goal; tick++) {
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

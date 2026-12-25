/* eslint-env mocha */

const assert = require('assert')
const { EventEmitter } = require('events')
const { Vec3 } = require('vec3')
const { Physics, PlayerState } = require('prismarine-physics')
const { pathfinder, goals } = require('mineflayer-pathfinder')
const Move = require('mineflayer-pathfinder/lib/move')

const VERSION = '1.21.4'

// The rim of a cliff, seen in the wild: a way along the top steps a block down, slantwise, onto a spur one block wide, and
// from there slantwise back onto the next ledge. Between those two steps, inside the corner, there is nothing.
const ROUTE = [[-1, 82, 5], [-2, 82, 4], [-2, 82, 3], [-2, 82, 2], [-1, 82, 1], [0, 81, 0], [1, 81, 1], [2, 81, 2], [3, 81, 3], [4, 81, 4]]
function groundAt (x, z) {
  if (x === 0 && z === 0) return 80
  if (x <= 0 && z >= 1) return 81
  if (x >= 1 && z >= x) return 80
  return 50
}

function walker (turn) {
  const registry = require('minecraft-data')(VERSION)
  const Block = require('prismarine-block')(VERSION)
  const world = {
    getBlock (pos) {
      const at = pos.floored()
      const b = Block.fromStateId(at.y <= groundAt(at.x, at.z) ? registry.blocksByName.stone.defaultState : 0, 0)
      b.position = at
      return b
    }
  }
  const [x, y, z] = ROUTE[0]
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
      position: new Vec3(x + 0.5, y, z + 0.5),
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
  // Only the way the test is about.
  bot.pathfinder.movements.getNeighbors = node => {
    const i = ROUTE.findIndex(([a, b, c]) => a === node.x && b === node.y && c === node.z)
    return i < 0 || i === ROUTE.length - 1 ? [] : [new Move(...ROUTE[i + 1], 0, 1)]
  }
  // Its head turns by up to `turn` a tick, and while it is on the way the bot goes where it means to by the keys, as a
  // player does: the ones nearest its heading from the way it faces. A jump waits until it faces that way.
  const KEYS = [['forward'], ['forward', 'left'], ['left'], ['back', 'left'], ['back'], ['back', 'right'], ['right'], ['forward', 'right']]
  bot.on('physicsTick', () => {
    const angle = () => Math.atan2(Math.sin(facing - bot.entity.yaw), Math.cos(facing - bot.entity.yaw))
    bot.entity.yaw += Math.sign(angle()) * Math.min(turn, Math.abs(angle()))
    const asked = { ...bot.controlState }
    const pressed = { ...asked }
    const octant = (Math.round(angle() / (Math.PI / 4)) + 8) % 8
    if (asked.forward && octant !== 0) {
      const waits = asked.jump && bot.entity.onGround
      for (const key of ['forward', 'back', 'left', 'right']) pressed[key] = !waits && KEYS[octant].includes(key)
      pressed.sprint = asked.sprint && pressed.forward
      pressed.jump = asked.jump && !waits
    }
    const state = new PlayerState(bot, pressed)
    bot.physics.simulatePlayer(state, world).apply(bot)
  })
  return bot
}

describe('a corner at the rim of a cliff', () => {
  const realNow = performance.now
  let clock
  beforeEach(() => {
    clock = 0
    performance.now = () => (clock += 0.02)
  })
  afterEach(() => { performance.now = realNow })

  for (const degrees of [180, 30, 18, 12, 9, 7]) {
    it(`is walked round without a fall, turning ${degrees} degrees a tick`, async () => {
      const bot = walker(degrees * Math.PI / 180)
      const goal = new goals.GoalBlock(...ROUTE[ROUTE.length - 1])
      const way = []
      bot.pathfinder.setGoal(goal)
      for (let tick = 0; tick < 300 && bot.pathfinder.goal; tick++) {
        clock = (tick + 1) * 50
        bot.emit('physicsTick')
        const p = bot.entity.position
        way.push(`${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}`)
        assert.ok(p.y > 80.5, `it fell: ${way.slice(-12).join(' ')}`)
        await new Promise(resolve => setImmediate(resolve))
      }
      assert.ok(goal.isEnd(bot.entity.position.floored()), `the bot is at ${bot.entity.position}`)
    })
  }
})

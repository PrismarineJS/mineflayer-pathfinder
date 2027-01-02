/* eslint-env mocha */

const assert = require('assert')
const { EventEmitter } = require('events')
const { Vec3 } = require('vec3')
const { Physics, PlayerState } = require('prismarine-physics')
const { pathfinder, goals } = require('mineflayer-pathfinder')

const VERSION = '1.21.4'

// A bot with the game's own physics and no server, on stone that is there where `solid(x, y, z)` says so. Its search takes many
// ticks, so it hands over one part of the route after another while the bot is on its way.
function walker (solid, position) {
  const registry = require('minecraft-data')(VERSION)
  const Block = require('prismarine-block')(VERSION)
  const world = {
    getBlock (pos) {
      const at = pos.floored()
      const b = Block.fromStateId(solid(at.x, at.y, at.z) ? registry.blocksByName.stone.defaultState : 0, 0)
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
      position,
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
  Object.assign(bot.pathfinder.movements, { canDig: false, allow1by1towers: false, scafoldingBlocks: [] })
  bot.pathfinder.tickTimeout = 0.2
  bot.on('physicsTick', () => {
    const state = new PlayerState(bot, { ...bot.controlState })
    bot.physics.simulatePlayer(state, world).apply(bot)
  })
  return bot
}

describe('a route handed over to a bot on its way', () => {
  const realNow = performance.now
  let clock
  beforeEach(() => {
    clock = 0
    performance.now = () => (clock += 0.05)
  })
  afterEach(() => { performance.now = realNow })

  // Where each part of the route began and where the bot was then, how often it got stuck, and every place it has been
  async function walk (solid, from, to) {
    const bot = walker(solid, from)
    const began = []
    const been = []
    let stuck = 0
    bot.on('path_update', ({ path: [first] }) => {
      if (first) began.push({ at: bot.entity.position.clone(), step: new Vec3(first.x, first.y, first.z).floored().toString() })
    })
    bot.on('path_reset', reason => { if (reason === 'stuck') stuck++ })
    bot.pathfinder.setGoal(new goals.GoalBlock(to.x, to.y, to.z))
    for (let tick = 0; tick < 400 && bot.pathfinder.goal; tick++) {
      been.push(bot.entity.position.clone())
      bot.emit('physicsTick')
      await new Promise(resolve => setImmediate(resolve))
      clock = (tick + 1) * 50
    }
    assert.strictEqual(bot.pathfinder.goal, null, `the bot is at ${bot.entity.position}`)
    assert.strictEqual(stuck, 0)
    return { began, been }
  }

  // Two pillars side by side, the far one a block higher, and from that one a jump over a chasm
  const pillars = (x, y, z) => {
    if (x === 0 && z === 0) return y <= 63
    if (x === -1 && z === 0) return y <= 64
    return x === -1 && z <= -4 && y <= 63
  }
  for (const [x, z] of [[0.5, 0.9], [0.5, 0.5], [0.43, 0.3]]) {
    it(`begins with the step up that a jump leaves from, for a bot at ${x}, ${z} below it`, async () => {
      const { began } = await walk(pillars, new Vec3(x, 64, z), new Vec3(-1, 64, -14))
      const up = began.findIndex(({ at }) => at.x < 0 && at.y >= 65)
      const before = began.slice(0, up < 0 ? undefined : up)
      assert.ok(before.length > 1, 'the search goes on for more than a tick')
      assert.deepStrictEqual([...new Set(before.map(({ step }) => step))], ['(-1, 65, 0)'])
    })
  }

  for (const z of [-0.5, -0.7, -0.9]) {
    it(`does not send a bot at ${z}, by the edge a jump leaves from, back to the middle of the block`, async () => {
      const gap = (x, y, z) => x === 0 && y <= 63 && (z >= -1 || z <= -5)
      const { been } = await walk(gap, new Vec3(0.5, 64, z), new Vec3(0, 64, -12))
      let farthest = Infinity
      for (const at of been) {
        assert.ok(at.z < farthest + 0.1, `it went back to ${at} from ${farthest}`)
        farthest = Math.min(farthest, at.z)
      }
    })
  }

  it('does not send a bot already past a ridge back up on it', async () => {
    const ridge = (x, y, z) => x >= 0 && x <= 1 && y <= (z === 0 ? 64 : 63)
    const { been } = await walk(ridge, new Vec3(0.5, 64, -0.4), new Vec3(0, 64, -12))
    assert.ok(Math.max(...been.map(at => at.y)) < 64.1)
  })
})

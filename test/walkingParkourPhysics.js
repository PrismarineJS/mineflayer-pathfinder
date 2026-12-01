/* eslint-env mocha */

const assert = require('assert')
const md = require('minecraft-data')('1.12.2')
const { Physics: PhysicsEngine } = require('prismarine-physics')
const Block = require('prismarine-block')(md)
const { Vec3 } = require('vec3')
const PathPhysics = require('../lib/physics')

// Two ledges at y = 1 (floor blocks at y = 0), with x = 1 and x = 2 empty.
// The bot starts in the middle of the takeoff block at x = 0.5.
function physicsForGap (gap) {
  const stone = md.blocksByName.stone.id
  const air = md.blocksByName.air.id
  const blockAt = (position) => {
    const onLedge = position.x === 0 || position.x >= gap + 1
    const id = position.y === 0 && onLedge ? stone : air
    const block = Block.fromStateId(md.blocksArray[id].minStateId, 0)
    block.position = position
    return block
  }
  const engine = PhysicsEngine(md, { getBlock: position => blockAt(position) })
  const bot = {
    version: '1.12.2',
    registry: md,
    game: { minY: 0 },
    blockAt: (position) => blockAt(position),
    entity: {
      position: new Vec3(0.5, 1, 8.5),
      velocity: new Vec3(0, 0, 0),
      onGround: true,
      isInWater: false,
      isInLava: false,
      isInWeb: false,
      isCollidedHorizontally: false,
      isCollidedVertically: false,
      elytraFlying: false,
      yaw: 0,
      pitch: 0,
      attributes: {},
      effects: {}
    },
    jumpTicks: 0,
    jumpQueued: false,
    fireworkRocketDuration: 0,
    inventory: { slots: [] },
    controlState: {
      forward: false,
      back: false,
      left: false,
      right: false,
      jump: false,
      sprint: false,
      sneak: false
    },
    physics: engine
  }
  return new PathPhysics(bot)
}

function landedOnFarLedge (state, gap) {
  return state.onGround && state.pos.x >= gap + 1 && Math.abs(state.pos.y - 1) < 0.1
}

describe('walking parkour physics', () => {
  it('clears a two-block gap without sprinting when the jump is timed on the takeoff block', () => {
    const physics = physicsForGap(2)
    const state = physics.simulateUntil(
      state => landedOnFarLedge(state, 2),
      (state, tick) => {
        state.yaw = -Math.PI / 2 // face +x, towards the landing block
        state.control.forward = state.pos.x < 3.5
        state.control.jump = tick === 4
        state.control.sprint = false
      },
      60
    )
    assert.ok(landedOnFarLedge(state, 2), `bot ended at ${state.pos}, onGround=${state.onGround}`)
  })

  it('also clears a one-block gap without sprinting', () => {
    const physics = physicsForGap(1)
    const state = physics.simulateUntil(
      state => landedOnFarLedge(state, 1),
      (state, tick) => {
        state.yaw = -Math.PI / 2
        state.control.forward = state.pos.x < 2.5
        state.control.jump = tick === 0
        state.control.sprint = false
      },
      60
    )
    assert.ok(landedOnFarLedge(state, 1), `bot ended at ${state.pos}, onGround=${state.onGround}`)
  })
})

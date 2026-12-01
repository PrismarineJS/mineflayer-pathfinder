/* eslint-env mocha */

const assert = require('assert')
const { EventEmitter } = require('events')
const md = require('minecraft-data')('1.12.2')
const { Physics: PhysicsEngine, PlayerState } = require('prismarine-physics')
const Block = require('prismarine-block')(md)
const { Vec3 } = require('vec3')
const { pathfinder: inject, Movements, goals } = require('..')

const stone = md.blocksByName.stone.id
const air = md.blocksByName.air.id

function makeBot (gap, allowSprinting) {
  const blockAt = (position) => {
    const onLedge = position.x === 0 || position.x >= gap + 1
    const block = Block.fromStateId(md.blocksArray[position.y === 0 && onLedge ? stone : air].minStateId, 0)
    block.position = position
    return block
  }
  const engine = PhysicsEngine(md, { getBlock: position => blockAt(position) })
  const bot = new EventEmitter()
  bot.version = '1.12.2'
  bot.registry = md
  bot.game = { minY: 0 }
  bot.blockAt = (position) => blockAt(position)
  bot.physics = engine
  bot.inventory = { items: () => [], slots: [] }
  bot.entities = {}
  bot.entity = {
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
  }
  bot.jumpTicks = 0
  bot.jumpQueued = false
  bot.fireworkRocketDuration = 0
  bot.controlState = {
    forward: false,
    back: false,
    left: false,
    right: false,
    jump: false,
    sprint: false,
    sneak: false
  }
  bot.setControlState = (name, value) => { bot.controlState[name] = value }
  bot.clearControlStates = () => {
    for (const name of Object.keys(bot.controlState)) bot.controlState[name] = false
  }
  bot.look = (yaw, pitch) => {
    bot.entity.yaw = yaw
    bot.entity.pitch = pitch
  }
  bot.pathfinder = {}

  inject(bot)
  const movements = new Movements(bot)
  movements.canDig = false
  movements.allowParkour = true
  movements.allowSprinting = allowSprinting
  bot.pathfinder.setMovements(movements)
  return { bot, engine }
}

function runWalk (gap, allowSprinting) {
  const { bot, engine } = makeBot(gap, allowSprinting)
  let reached = false
  bot.on('goal_reached', () => { reached = true })
  bot.pathfinder.setGoal(new goals.GoalBlock(gap + 1, 1, 8))

  let jumped = false
  for (let tick = 0; tick < 200; tick++) {
    bot.emit('physicsTick')
    if (bot.controlState.jump) jumped = true
    const state = new PlayerState(bot, { ...bot.controlState })
    state.yaw = bot.entity.yaw
    engine.simulatePlayer(state, { getBlock: position => bot.blockAt(position) })
    state.apply(bot)
    if (bot.entity.position.x >= gap + 0.95 && bot.entity.onGround && Math.abs(bot.entity.position.y - 1) < 0.1) {
      return { landed: true, reached, jumped, tick, position: bot.entity.position.toString() }
    }
    if (bot.entity.position.y < -5) break
  }
  return { landed: false, reached, jumped, position: bot.entity.position.toString() }
}

describe('parkour executor', () => {
  it('lands on the far ledge across a two-block gap without sprinting', () => {
    const result = runWalk(2, false)
    assert.ok(result.landed, `bot did not land: ${JSON.stringify(result)}`)
    assert.ok(result.jumped, 'the executor must tap jump on the takeoff block')
  })

  it('still lands across a one-block gap without sprinting', () => {
    const result = runWalk(1, false)
    assert.ok(result.landed, `bot did not land: ${JSON.stringify(result)}`)
  })

  it('still lands across a two-block gap with sprinting', () => {
    const result = runWalk(2, true)
    assert.ok(result.landed, `bot did not land: ${JSON.stringify(result)}`)
  })
})

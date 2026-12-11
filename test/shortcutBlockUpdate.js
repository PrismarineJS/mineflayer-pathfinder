/* eslint-env mocha */

const assert = require('assert')
const { EventEmitter } = require('events')
const { Vec3 } = require('vec3')
const { Physics: PhysicsEngine } = require('prismarine-physics')
const { pathfinder, Movements, goals } = require('..')

function createShortcutFixture (version = '1.21.4') {
  const registry = require('minecraft-data')(version)
  const Block = require('prismarine-block')(version)
  const blocks = new Map()
  const bot = new EventEmitter()
  bot.registry = registry
  bot.version = version
  bot.supportFeature = (feature) => registry.supportFeature(feature)
  bot.game = { minY: -64 }
  bot.controlState = {
    forward: false,
    back: false,
    left: false,
    right: false,
    jump: false,
    sprint: false,
    sneak: false
  }
  bot.setControlState = (control, state) => {
    bot.controlState[control] = state
  }
  bot.clearControlStates = () => {
    for (const key of Object.keys(bot.controlState)) {
      bot.controlState[key] = false
    }
  }
  bot.entity = {
    position: new Vec3(0.5, 64, 0.5),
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
    effects: {},
    attributes: {}
  }
  bot.look = (yaw, pitch) => {
    bot.entity.yaw = yaw
    bot.entity.pitch = pitch
  }
  bot.lookAt = () => {}
  bot.entities = {}
  bot.inventory = { items: () => [], slots: new Array(46).fill(null) }
  bot.blockAt = (pos) => {
    const floored = pos.floored()
    const stateId = blocks.get(floored.toString()) ?? registry.blocksByName.air.defaultState
    const block = Block.fromStateId(stateId, 0)
    block.position = floored
    return block
  }
  bot.physics = PhysicsEngine(registry, { getBlock: (pos) => bot.blockAt(pos) })

  function setBlock (name, pos) {
    const floored = pos.floored()
    const oldBlock = bot.blockAt(floored)
    blocks.set(floored.toString(), registry.blocksByName[name].defaultState)
    const newBlock = bot.blockAt(floored)
    return { oldBlock, newBlock }
  }

  pathfinder(bot)
  bot.pathfinder.tickTimeout = 1000
  const movements = new Movements(bot)
  movements.canDig = false
  movements.allow1by1towers = false
  movements.allowParkour = false
  movements.allowEntityDetection = false
  bot.pathfinder.setMovements(movements)
  bot.pathfinder.enablePathShortcut = true

  return { bot, setBlock }
}

describe('shortcut path blockUpdate invalidation', function () {
  it('resets a single-segment shortcut path when a block changes in front of the bot', function () {
    const { bot, setBlock } = createShortcutFixture()
    for (let x = -1; x <= 11; x++) {
      for (let z = -2; z <= 2; z++) {
        setBlock('stone', new Vec3(x, 63, z))
      }
    }

    const resets = []
    bot.on('path_reset', (reason) => resets.push(reason))

    bot.pathfinder.setGoal(new goals.GoalBlock(10, 64, 0))
    bot.emit('physicsTick')
    assert.strictEqual(bot.pathfinder.isMoving(), true)
    resets.length = 0

    // Far block change must not reset the path
    const farChange = setBlock('stone', new Vec3(5, 64, 5))
    bot.emit('blockUpdate', farChange.oldBlock, farChange.newBlock)
    assert.deepStrictEqual(resets, [])

    // Block change behind the bot after advancing must not reset the remaining segment
    bot.entity.position = new Vec3(6.5, 64, 0.5)
    const behindChange = setBlock('stone', new Vec3(2, 64, 0))
    bot.emit('blockUpdate', behindChange.oldBlock, behindChange.newBlock)
    assert.deepStrictEqual(resets, [])

    // Block placed directly on the remaining shortcut segment interior must reset the path
    const midChange = setBlock('stone', new Vec3(8, 64, 0))
    bot.emit('blockUpdate', midChange.oldBlock, midChange.newBlock)
    assert.deepStrictEqual(resets, ['block_updated'])
  })

  it('resets a multi-segment shortcut path when a block changes along a later segment', function () {
    const { bot, setBlock } = createShortcutFixture()
    for (let x = -1; x <= 10; x++) {
      for (let z = -1; z <= 10; z++) {
        setBlock('stone', new Vec3(x, 63, z))
      }
    }
    // Wall forcing a multi-segment U-turn shortcut route around x = 7
    for (let x = -1; x <= 6; x++) {
      setBlock('stone', new Vec3(x, 64, 2))
      setBlock('stone', new Vec3(x, 65, 2))
    }

    let latestPath = null
    bot.on('path_update', (res) => { latestPath = res.path })
    const resets = []
    bot.on('path_reset', (reason) => resets.push(reason))

    bot.pathfinder.setGoal(new goals.GoalBlock(0, 64, 8))
    bot.emit('physicsTick')
    assert.ok(latestPath && latestPath.length >= 2, 'expected multi-segment shortcut path')
    resets.length = 0

    // Midpoint of the final shortcut leg (outside the first leg's AABB)
    const lastIdx = latestPath.length - 1
    const segStart = latestPath[lastIdx - 1]
    const segEnd = latestPath[lastIdx]
    const midBlockPos = new Vec3(
      Math.floor((segStart.x + segEnd.x) / 2),
      64,
      Math.floor((segStart.z + segEnd.z) / 2)
    )
    const laterLegChange = setBlock('stone', midBlockPos)
    bot.emit('blockUpdate', laterLegChange.oldBlock, laterLegChange.newBlock)
    assert.deepStrictEqual(resets, ['block_updated'])
  })

  it('treats blocks 1 block to either side of a shortcut segment symmetrically', function () {
    for (const sideZ of [-1, 1]) {
      const { bot, setBlock } = createShortcutFixture()
      for (let x = -1; x <= 11; x++) {
        for (let z = -2; z <= 2; z++) {
          setBlock('stone', new Vec3(x, 63, z))
        }
      }

      const resets = []
      bot.on('path_reset', (reason) => resets.push(reason))

      bot.pathfinder.setGoal(new goals.GoalBlock(10, 64, 0))
      bot.emit('physicsTick')
      resets.length = 0

      const sideChange = setBlock('stone', new Vec3(5, 64, sideZ))
      bot.emit('blockUpdate', sideChange.oldBlock, sideChange.newBlock)
      assert.deepStrictEqual(resets, ['block_updated'], `expected reset for z=${sideZ}`)
    }
  })
})

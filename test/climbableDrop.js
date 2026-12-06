/* eslint-env mocha */

const assert = require('assert')
const { EventEmitter } = require('events')
const { Vec3 } = require('vec3')
const { Movements } = require('..')

function fixture (version = '1.21.4') {
  const registry = require('minecraft-data')(version)
  const Block = require('prismarine-block')(version)
  const blocks = new Map()
  const bot = new EventEmitter()
  bot.registry = registry
  bot.game = { minY: -64 }
  bot.entity = { position: new Vec3(0.5, 64, 0.5), effects: {}, onGround: true }
  bot.entities = {}
  bot.inventory = { items: () => [] }
  bot.blockAt = p => {
    const position = p.floored()
    const stateId = blocks.get(position.toString()) ?? registry.blocksByName.air.defaultState
    const b = Block.fromStateId(stateId, 0)
    b.position = position
    return b
  }
  function put (name, position, properties = {}) {
    const data = registry.blocksByName[name]
    for (let state = data.minStateId; state <= data.maxStateId; state++) {
      const b = Block.fromStateId(state, 0)
      if (Object.entries(properties).every(([key, value]) => b.getProperties()[key] === value)) {
        blocks.set(position.toString(), state)
        return
      }
    }
    throw new Error(`No matching state for ${name}`)
  }
  const movements = new Movements(bot)
  // Vines are climbed: they are not among the climbables unless added.
  movements.climbables.add(registry.blocksByName.vine.id)
  return { put, movements }
}

// A tower of stone at x = 0 with its top at y = 63, so the bot stands on it at y = 64, and the ground at y = 50
// beside it. With `vines`, a column of them hangs on the tower's east face at x = 1, from y = `from` down to
// y = `to`.
function tower ({ vines = false, from = 63, to = 51 } = {}) {
  const { put, movements } = fixture()
  for (let y = 50; y <= 63; y++) put('stone', new Vec3(0, y, 0))
  for (let x = -2; x <= 4; x++) put('stone', new Vec3(x, 50, 0))
  if (vines) for (let y = to; y <= from; y++) put('vine', new Vec3(1, y, 0), { west: true })
  return movements
}

function dropsEast (movements) {
  const neighbors = []
  movements.getMoveDropDown({ x: 0, y: 64, z: 0, remainingBlocks: 0 }, { x: 1, z: 0 }, neighbors)
  return neighbors.map(n => `${n.x},${n.y},${n.z}`)
}

describe('dropping down past vines', function () {
  it('a drop of thirteen blocks onto bare ground is no move', function () {
    assert.deepStrictEqual(dropsEast(tower()), [])
  })

  it('vines down the face, from the top to the ground, are a way down', function () {
    assert.deepStrictEqual(dropsEast(tower({ vines: true })), ['1,51,0'])
  })

  it('the slide down vines costs more the longer it is', function () {
    const neighbors = []
    tower({ vines: true }).getMoveDropDown({ x: 0, y: 64, z: 0, remainingBlocks: 0 }, { x: 1, z: 0 }, neighbors)
    // Thirteen blocks down, four of them an ordinary drop
    assert.strictEqual(neighbors[0].cost, 1 + 13 - 4)
  })

  it('vines that end within a drop of the ground are a way down', function () {
    assert.deepStrictEqual(dropsEast(tower({ vines: true, to: 54 })), ['1,51,0'])
  })

  it('vines that end high above the ground are no way down', function () {
    assert.deepStrictEqual(dropsEast(tower({ vines: true, to: 58 })), [])
  })

  it('vines that begin far below the top are no way down', function () {
    assert.deepStrictEqual(dropsEast(tower({ vines: true, from: 57 })), [])
  })

  it('vines that are not climbables are no way down', function () {
    const movements = tower({ vines: true })
    movements.climbables.delete(movements.bot.registry.blocksByName.vine.id)
    assert.deepStrictEqual(dropsEast(movements), [])
  })

  it('a short drop onto ground is unchanged', function () {
    const { put, movements } = fixture()
    put('stone', new Vec3(0, 63, 0))
    put('stone', new Vec3(1, 60, 0))
    const neighbors = []
    movements.getMoveDropDown({ x: 0, y: 64, z: 0, remainingBlocks: 0 }, { x: 1, z: 0 }, neighbors)
    assert.deepStrictEqual(neighbors.map(n => `${n.x},${n.y},${n.z}`), ['1,61,0'])
  })
})

/* eslint-env mocha */

const assert = require('assert')
const mcData = require('minecraft-data')('1.16.5')
const Block = require('prismarine-block')(mcData)
const Movements = require('../lib/movements')
const Move = require('../lib/move')

// A ledge at x = 0, empty air for `gap` cells, then another ledge.
// The bot stands with its feet at y = 1, so the floor under it is y = 0.
function movementsFor (gap, allowSprinting) {
  const stone = mcData.blocksByName.stone.id
  const air = mcData.blocksByName.air.id
  const blockAt = (position) => {
    const onLedge = position.x === 0 || position.x >= gap + 1
    const id = position.y === 0 && onLedge ? stone : air
    const block = Block.fromStateId(mcData.blocksArray[id].minStateId, 0)
    block.position = position
    return block
  }
  const bot = { registry: mcData, blockAt, game: { minY: 0 }, entity: { position: { x: 0, y: 1, z: 0 } } }
  const movements = new Movements(bot)
  movements.canDig = false
  movements.allowParkour = true
  movements.allowSprinting = allowSprinting
  return movements
}

function parkourNeighbors (gap, allowSprinting) {
  const neighbors = []
  movementsFor(gap, allowSprinting).getMoveParkourForward(new Move(0, 1, 0, 0, 0), { x: 1, z: 0 }, neighbors)
  return neighbors
}

describe('walking parkour', () => {
  it('crosses a one-block gap without sprinting', () => {
    const neighbors = parkourNeighbors(1, false)
    assert.strictEqual(neighbors.length, 1)
    assert.strictEqual(neighbors[0].x, 2)
    assert.strictEqual(neighbors[0].parkour, true)
  })

  it('crosses a two-block gap without sprinting', () => {
    const neighbors = parkourNeighbors(2, false)
    assert.strictEqual(neighbors.length, 1, 'a walking jump must reach the far ledge')
    assert.strictEqual(neighbors[0].x, 3)
    assert.strictEqual(neighbors[0].y, 1)
    assert.strictEqual(neighbors[0].parkour, true)
    assert.deepStrictEqual(neighbors[0].toBreak, [])
    assert.deepStrictEqual(neighbors[0].toPlace, [], 'no scaffolding is needed for a gap jump')
  })

  it('still refuses a three-block gap without sprinting', () => {
    assert.strictEqual(parkourNeighbors(3, false).length, 0)
  })

  it('keeps the sprint jumps unchanged', () => {
    assert.strictEqual(parkourNeighbors(2, true)[0]?.x, 3)
    assert.strictEqual(parkourNeighbors(3, true)[0]?.x, 4)
  })
})

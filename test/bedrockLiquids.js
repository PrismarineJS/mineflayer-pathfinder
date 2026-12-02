/* eslint-env mocha */

const assert = require('assert')
const Movements = require('../lib/movements')
const Move = require('../lib/move')

// Bedrock names water and lava that are still spreading as blocks of their own, flowing_water and
// flowing_lava, where Java has one block for each with a level.
const registry = require('minecraft-data')('bedrock_1.20.80')
const Block = require('prismarine-block')(registry)

function movementsFor (blocks) {
  const movements = new Movements({
    registry,
    game: { minY: -64 },
    blockAt: position => {
      const kind = blocks[`${position.x},${position.y},${position.z}`] || (position.y < 0 ? 'stone' : 'air')
      const block = Block.fromStateId(registry.blocksByName[kind].defaultState, 0)
      block.position = position
      return block
    }
  })
  movements.canDig = false
  return movements
}

describe('Bedrock spreading liquids', () => {
  const start = new Move(0, 0, 0, 0, 0)

  it('does not walk into spreading lava', () => {
    const movements = movementsFor({ '1,0,0': 'flowing_lava' })
    const neighbors = movements.getNeighbors(start)
    assert.ok(neighbors.length > 0)
    assert.ok(!neighbors.some(n => n.x === 1 && n.z === 0), 'a step into the lava was planned')
  })

  it('takes spreading water for water', () => {
    const movements = movementsFor({ '0,0,0': 'flowing_water', '0,1,0': 'flowing_water' })
    assert.strictEqual(movements.getBlock(start, 0, 0, 0).liquid, true)
    const neighbors = []
    movements.getMoveWaterExit(start, neighbors)
    assert.ok(neighbors.some(n => n.x === 0 && n.y === 1 && n.z === 0), 'no swim up through running water')
  })
})

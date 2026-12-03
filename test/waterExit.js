/* eslint-env mocha */

const assert = require('assert')
const Movements = require('../lib/movements')
const Move = require('../lib/move')

function movementsFor (blocks) {
  const registry = require('minecraft-data')('1.20.4')
  const Block = require('prismarine-block')(registry)
  const movements = new Movements({
    registry,
    blockAt: position => {
      const kind = blocks[`${position.x},${position.y},${position.z}`] || 'air'
      const block = Block.fromStateId(registry.blocksByName[kind].minStateId, 0)
      block.position = position
      return block
    }
  })
  movements.canDig = false
  return movements
}

describe('water exit movements', () => {
  const start = new Move(0, 0, 0, 0, 0)

  it('swims up through a water column without scaffolding', () => {
    const movements = movementsFor({ '0,0,0': 'water', '0,1,0': 'water' })
    const neighbors = []
    movements.getMoveWaterExit(start, neighbors)
    assert.ok(neighbors.some(n => n.x === 0 && n.y === 1 && n.z === 0 && n.toPlace.length === 0))
  })

  it('plans a step from water onto a clear shore', () => {
    const movements = movementsFor({ '0,0,0': 'water', '1,0,0': 'stone' })
    const neighbors = []
    movements.getMoveWaterExit(start, neighbors)
    assert.ok(neighbors.some(n => n.x === 1 && n.y === 1 && n.z === 0))
  })

  it('does not plan an exit under a solid ceiling', () => {
    const movements = movementsFor({ '0,0,0': 'water', '0,2,0': 'stone', '1,0,0': 'stone' })
    const neighbors = []
    movements.getMoveWaterExit(start, neighbors)
    assert.strictEqual(neighbors.length, 0)
  })

  it('breaks through ice overhead to swim up and to climb onto a shore', () => {
    const movements = movementsFor({ '0,0,0': 'water', '0,1,0': 'water', '0,2,0': 'ice', '1,1,0': 'stone' })
    movements.canDig = true
    movements.bot.pathfinder = { bestHarvestTool: () => null }
    movements.bot.entity = { effects: [] }
    const neighbors = []
    movements.getMoveWaterExit(start, neighbors)
    const up = neighbors.find(n => n.x === 0 && n.y === 1 && n.z === 0)
    assert.ok(up, 'swims up')
    assert.deepStrictEqual(up.toBreak.map(p => [p.x, p.y, p.z]), [[0, 2, 0]], 'breaking the ice over its head')
    assert.ok(up.cost > 1 + movements.liquidCost, 'which costs more than swimming up through open water')
  })

  it('breaks through a roof over the top of the water and climbs out onto its edge', () => {
    // Ice over the water at the head's height, the pond's bank a block of stone beside it at the same height.
    const movements = movementsFor({ '0,0,0': 'water', '0,1,0': 'ice', '1,0,0': 'stone', '1,1,0': 'stone' })
    movements.canDig = true
    movements.bot.pathfinder = { bestHarvestTool: () => null }
    movements.bot.entity = { effects: [] }
    const neighbors = []
    movements.getMoveWaterExit(start, neighbors)
    const out = neighbors.find(n => n.x === 1 && n.y === 2 && n.z === 0)
    assert.ok(out, 'climbs out onto the bank beside the roof')
    assert.deepStrictEqual(out.toBreak.map(p => [p.x, p.y, p.z]), [[0, 1, 0]], 'breaking only the ice over its head')
    const dug = neighbors.find(n => n.x === 1 && n.y === 1 && n.z === 0)
    assert.ok(!dug || dug.cost > out.cost, 'cheaper than digging into the bank from the water')
  })

  it('climbs out of a hole already open in a roof, onto its edge', () => {
    // A hole broken in the ice over a pond, open air where the ice was (Bedrock leaves no water there), with the ice
    // beside it a block over the water: the swimmer climbs out over the edge of the hole.
    const movements = movementsFor({ '0,0,0': 'water', '1,0,0': 'water', '1,1,0': 'ice' })
    const neighbors = []
    movements.getMoveWaterExit(start, neighbors)
    const out = neighbors.find(n => n.x === 1 && n.y === 2 && n.z === 0)
    assert.ok(out, 'climbs out onto the ice beside the hole')
    assert.deepStrictEqual(out.toBreak, [], 'with nothing to break')
  })

  it('does not climb out over a roof it may not break', () => {
    const movements = movementsFor({ '0,0,0': 'water', '0,1,0': 'bedrock', '1,0,0': 'stone', '1,1,0': 'stone' })
    movements.canDig = true
    const neighbors = []
    movements.getMoveWaterExit(start, neighbors)
    assert.ok(!neighbors.some(n => n.y === 2), 'no way out over bedrock')
  })

  it('does not break a roof it may not break', () => {
    const movements = movementsFor({ '0,0,0': 'water', '0,1,0': 'water', '0,2,0': 'bedrock', '1,0,0': 'stone' })
    movements.canDig = true
    const neighbors = []
    movements.getMoveWaterExit(start, neighbors)
    assert.strictEqual(neighbors.length, 0)
  })

  for (const kind of ['lava', 'fire', 'cobweb']) {
    for (const y of [1, 2]) {
      it(`does not swim into ${kind} at height ${y}`, () => {
        const movements = movementsFor({ '0,0,0': 'water', '0,1,0': 'water', [`0,${y},0`]: kind })
        const neighbors = []
        movements.getMoveWaterExit(start, neighbors)
        assert.strictEqual(neighbors.length, 0)
      })
    }
  }

  it('does not swim upward from lava', () => {
    const movements = movementsFor({ '0,0,0': 'lava', '0,1,0': 'water' })
    const neighbors = []
    movements.getMoveWaterExit(start, neighbors)
    assert.strictEqual(neighbors.length, 0)
  })

  for (const y of [1, 2]) {
    it(`rejects an excluded ascent cell at height ${y}`, () => {
      const movements = movementsFor({ '0,0,0': 'water', '0,1,0': 'water' })
      movements.exclusionAreasStep.push(block => block.position.y === y ? 100 : 0)
      const neighbors = []
      movements.getMoveWaterExit(start, neighbors)
      assert.strictEqual(neighbors.length, 0)
    })
  }

  it('includes destination and head exclusion penalties in the ascent cost', () => {
    const movements = movementsFor({ '0,0,0': 'water', '0,1,0': 'water' })
    movements.exclusionAreasStep.push(block => block.position.y === 1 ? 7 : 3)
    const neighbors = []
    movements.getMoveWaterExit(start, neighbors)
    assert.strictEqual(neighbors.length, 1)
    assert.strictEqual(neighbors[0].cost, 1 + movements.liquidCost + 10)
  })
})

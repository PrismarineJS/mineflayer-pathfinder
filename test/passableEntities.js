/* eslint-env mocha */

const assert = require('assert')
const { Vec3 } = require('vec3')
const Movements = require('../lib/movements')

const registry = require('minecraft-data')('1.20.4')
const Block = require('prismarine-block')(registry)

// A block isn't dug or placed where an entity is in the way, unless the entity is one a block goes through:
// an item, an arrow, a thrown snowball. Minecraft 26.4's ice ball, which a frostbite throws, is one of those.
function movementsWith (entities) {
  const movements = new Movements({
    registry,
    game: { minY: -64 },
    entity: { position: new Vec3(0.5, 0, 0.5) },
    entities,
    blockAt: position => {
      const block = Block.fromStateId(registry.blocksByName[position.y < 0 ? 'stone' : 'air'].defaultState, 0)
      block.position = position
      return block
    }
  })
  movements.updateCollisionIndex()
  return movements
}

describe('entities a block goes through', () => {
  const at = (x, y, z) => new Vec3(x, y, z)

  it('counts a mob in a cell', () => {
    const movements = movementsWith({ 1: { name: 'zombie', position: at(2.5, 0, 0.5), width: 0.6, height: 1.95 } })
    assert.strictEqual(movements.getNumEntitiesAt(at(2, 0, 0), 0, 0, 0), 1)
  })

  it('counts neither a snowball nor an ice ball in flight', () => {
    const movements = movementsWith({
      1: { name: 'snowball', position: at(2.5, 0.5, 0.5), width: 0.25, height: 0.25 },
      2: { name: 'ice_ball', position: at(4.5, 0.5, 0.5), width: 0.25, height: 0.25 }
    })
    assert.strictEqual(movements.getNumEntitiesAt(at(2, 0, 0), 0, 0, 0), 0)
    assert.strictEqual(movements.getNumEntitiesAt(at(4, 0, 0), 0, 0, 0), 0)
  })
})

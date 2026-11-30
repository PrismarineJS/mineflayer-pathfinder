/* eslint-env mocha */

const assert = require('assert')
const Movements = require('../lib/movements')
const Move = require('../lib/move')

// Gaps a crouching player fits through: 1.5 high since 1.14, 1.65 from 1.9 to 1.13, none in 1.8.
// Lower than crouching is never planned: no crawling.

/** Movements over stone at y -1 and air above, with `blocks` by place ('x,y,z': 'name[props]'). */
function movementsFor (version, blocks) {
  const registry = require('minecraft-data')(version)
  const Block = require('prismarine-block')(registry)
  const legacy = registry.blocksByName.stone.minStateId === undefined
  const state = (s) => {
    if (!legacy) return s.includes('[') ? Block.fromString(`minecraft:${s}`, 0).stateId : registry.blocksByName[s].defaultState
    // Before 1.13 a state is the id and the metadata: 8 for a top half
    return registry.blocksByName[s.replace(/\[.*$/, '')].id * 16 + (/(type|half)=top/.test(s) ? 8 : 0)
  }
  const movements = new Movements({
    registry,
    game: { minY: -64 },
    blockAt: position => {
      const kind = blocks[`${position.x},${position.y},${position.z}`] || (position.y < 0 ? 'stone' : 'air')
      const block = Block.fromStateId(state(kind), 0)
      block.position = position
      return block
    }
  })
  movements.canDig = false
  return movements
}

const start = new Move(0, 0, 0, 0, 0)
const east = { x: 1, z: 0 }

function neighbors (m, node = start) {
  return m.getNeighbors(node)
}

const at = (moves, x, y, z) => moves.find(n => n.x === x && n.y === y && n.z === z)

/** A wall of stone at z -1 and z 1 beside x 0 to 3, so moves go along x. */
function hallway (blocks = {}) {
  const out = { ...blocks }
  for (let x = -1; x <= 3; x++) {
    for (const z of [-1, 1]) {
      out[`${x},0,${z}`] = 'stone'
      out[`${x},1,${z}`] = 'stone'
    }
  }
  return out
}

describe('crouching through low gaps', () => {
  const versions = { '1.8.8': null, '1.12.2': 1.65, '1.16.5': 1.5, '1.20.4': 1.5, '1.21.4': 1.5 }

  for (const [version, crouch] of Object.entries(versions)) {
    describe(version, () => {
      it(crouch === 1.5 ? 'walks crouched under a top slab (1.5)' : 'does not go under a top slab (1.5)', () => {
        const m = movementsFor(version, hallway({ '1,1,0': 'stone_slab[type=top]' }))
        const move = at(neighbors(m), 1, 0, 0)
        if (crouch === 1.5) {
          assert.ok(move, 'a move')
          assert.strictEqual(move.crouch, true)
          assert.deepStrictEqual(move.toBreak, [])
        } else {
          assert.strictEqual(move, undefined)
        }
      })

      it(crouch !== null ? 'walks crouched on a carpet under a top trapdoor (1.75)' : 'does not go on a carpet under a top trapdoor (1.75)', () => {
        const m = movementsFor(version, hallway({ '1,0,0': crouch === 1.5 ? 'white_carpet' : 'carpet', '1,1,0': 'iron_trapdoor[facing=north,half=top,open=false]' }))
        if (version === '1.8.8') return // minecraft-data has the shape of a bottom trapdoor for every 1.8 state
        const move = at(neighbors(m), 1, 0, 0)
        if (crouch !== null) {
          assert.ok(move, 'a move')
          assert.strictEqual(move.crouch, true)
        } else {
          assert.strictEqual(move, undefined)
        }
      })

      it('walks standing under a top trapdoor (1.81)', () => {
        if (version === '1.8.8') return
        const m = movementsFor(version, hallway({ '1,1,0': 'iron_trapdoor[facing=north,half=top,open=false]' }))
        const move = at(neighbors(m), 1, 0, 0)
        assert.ok(move, 'a move')
        assert.strictEqual(move.crouch, undefined)
      })

      it('never crawls under a bottom slab (1.0)', () => {
        const m = movementsFor(version, hallway({ '1,1,0': 'stone_slab[type=bottom]' }))
        assert.strictEqual(at(neighbors(m), 1, 0, 0), undefined)
      })

      if (crouch !== 1.5) return

      it('crouches diagonally under a top slab, with room on both sides', () => {
        const m = movementsFor(version, { '1,1,0': 'stone_slab[type=top]', '0,1,1': 'stone_slab[type=top]', '1,1,1': 'stone_slab[type=top]' })
        const out = []
        m.getMoveDiagonal(start, { x: 1, z: 1 }, out)
        assert.strictEqual(out.length, 1)
        assert.strictEqual(out[0].crouch, true)
      })

      it('steps up onto a slab under a low ceiling crouched', () => {
        // Floor slab at 1,0,0 (top 0.5), a full block at 1,2,0 and over the start: 1.5 of room
        const m = movementsFor(version, hallway({ '1,0,0': 'stone_slab[type=bottom]', '1,2,0': 'stone', '0,2,0': 'stone' }))
        const out = []
        m.getMoveJumpUp(start, east, out)
        assert.strictEqual(out.length, 1)
        assert.strictEqual(out[0].crouch, true)
        assert.deepStrictEqual([out[0].x, out[0].y, out[0].z], [1, 1, 0])
      })

      it('crouches over an edge under a top slab and drops', () => {
        const m = movementsFor(version, hallway({ '1,-1,0': 'air', '1,1,0': 'stone_slab[type=top]' }))
        const out = []
        m.getMoveDropDown(start, east, out)
        assert.strictEqual(out.length, 1)
        assert.strictEqual(out[0].crouch, true)
      })

      it('never jumps a block up into a low gap', () => {
        // A block at 1,0,0 with a top slab at 1,2,0: 1.5 over it
        const m = movementsFor(version, hallway({ '1,0,0': 'stone', '1,2,0': 'stone_slab[type=top]' }))
        const out = []
        m.getMoveJumpUp(start, east, out)
        assert.strictEqual(out.length, 0)
      })

      it('never jumps from inside a low gap', () => {
        // Under a top slab at 0,1,0, a block to jump onto at 1,0,0 and a pillar or parkour from here
        const m = movementsFor(version, hallway({ '0,1,0': 'stone_slab[type=top]', '1,0,0': 'stone' }))
        m.allow1by1towers = true
        const node = new Move(0, 0, 0, 5, 0)
        const out = []
        m.getMoveJumpUp(node, east, out)
        m.getMoveUp(node, out)
        m.getMoveParkourForward(node, { x: -1, z: 0 }, out)
        assert.deepStrictEqual(out, [])
      })

      it('goes by digging, as before, when crouching is turned off', () => {
        const m = movementsFor(version, hallway({ '1,1,0': 'stone_slab[type=top]' }))
        m.allowCrouching = false
        assert.strictEqual(at(neighbors(m), 1, 0, 0), undefined)
      })
    })
  }
})

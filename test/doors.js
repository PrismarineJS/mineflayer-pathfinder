/* eslint-env mocha */

// Doors, trapdoors and fence gates. The plan is checked for every state of every such block in a
// hallway, from each side; a walk with physics stands for each shape; and the scenarios walk the
// places they are found in. No server: the world is a map, and a click toggles a door a few ticks
// later, as the game does.

const assert = require('assert')
const { cases, judgePlan, judgeWalk } = require('./helpers/doorMatrix')
const { World, simBot, walkTo, Vec3 } = require('./helpers/doorSim')

const list = (name, all) => (process.env[name] ?? all).split(',').filter(Boolean)
const VERSIONS = list('DOOR_VERSIONS', '1.8.8,1.12.2,1.16.5,1.20.4,26.1')
const WALK_VERSIONS = list('DOOR_WALK_VERSIONS', '1.12.2,1.20.4,26.1')

for (const version of VERSIONS) {
  for (const kind of ['door', 'trapdoor', 'gate']) {
    describe(`every ${kind} state from each side, ${version}`, function () {
      this.timeout(300000)
      const verdicts = []

      it('plans a way exactly where the geometry has one, never across a panel, never clicking iron or digging', () => {
        for (const c of cases(version, kind)) verdicts.push(judgePlan(c))
        const bad = verdicts.filter(v => v.problems.length > 0)
        assert.deepStrictEqual(bad.slice(0, 10).map(v => `${v.c.label}: ${v.problems.join('; ')}`), [])
      })

      if (!WALK_VERSIONS.includes(version)) return
      it('walks each passable shape through with physics: there, no bump, no long stop, no iron clicked', async () => {
        const reps = new Map()
        for (const v of verdicts) if (v.expected && !reps.has(v.c.physicsKey)) reps.set(v.c.physicsKey, v)
        const bad = []
        for (const v of reps.values()) {
          const w = await judgeWalk(v.c, true)
          if (w.problems.length > 0) bad.push(`${v.c.label}: ${w.problems.join('; ')}`)
        }
        assert.deepStrictEqual(bad.slice(0, 10), [])
      })
    })
  }
}

// Builders for the scenarios, by modern names (doorSim maps them for old versions)
function door (w, x, z, facing, hinge, open, name = 'oak_door') {
  w.door(x, 0, z, facing, hinge, open, name)
}

/** Stone from `from` to `to`, three high, with the cells given carved out two high. */
function carved (version, from, to, cells) {
  const w = new World(version)
  w.fill([from[0], 0, from[1]], [to[0], 2, to[1]], 'stone')
  for (const [x, z] of cells) {
    w.set(x, 0, z, 'air')
    w.set(x, 1, z, 'air')
  }
  return w
}

function line (x0, z0, x1, z1) {
  const out = []
  for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++) out.push([x, z])
  return out
}

const hallway = version => carved(version, [-1, -6], [1, 6], line(0, -5, 0, 5))
const open = (w, x, y, z) => String(w.doorProps(x, y, z).open)

function walk (w, from, to, options) {
  const sim = simBot(w, new Vec3(from[0] + 0.5, from[1], from[2] + 0.5), options)
  return walkTo(sim, new Vec3(...to))
}

for (const version of WALK_VERSIONS) {
  describe(`doors in their places, walked with physics, ${version}`, function () {
    this.timeout(60000)

    it('opens a closed door on the way without stopping, and keeps off its edges', async () => {
      for (const latency of [2, 6]) {
        const w = hallway(version)
        door(w, 0, 0, 'north', 'left', false)
        const r = await walk(w, [0, 0, 4], [0, 0, -4], { latency })
        assert.ok(r.reached, 'reached')
        assert.ok(r.stoppedTicks * 50 <= 50, `stood still at the door for ${r.stoppedTicks * 50} ms`)
        assert.deepStrictEqual(r.bumps, [])
        assert.strictEqual(r.clicks.length, 2, 'opened, and shut behind')
        assert.strictEqual(open(w, 0, 0, 0), 'false')
      }
    })

    it('leaves the door open with closeDoorsBehind off', async () => {
      const w = hallway(version)
      door(w, 0, 0, 'north', 'left', false)
      const sim = simBot(w, new Vec3(0.5, 0, 4.5))
      sim.bot.pathfinder.closeDoorsBehind = false
      const r = await walkTo(sim, new Vec3(0, 0, -4))
      assert.ok(r.reached, 'reached')
      assert.strictEqual(r.clicks.length, 1)
      assert.strictEqual(open(w, 0, 0, 0), 'true')
    })

    it('takes another way when the server refuses to open a door', async () => {
      const w = new World(version)
      w.fill([-6, 0, 0], [6, 2, 0], 'stone')
      door(w, -2, 0, 'south', 'left', false)
      door(w, 3, 0, 'south', 'left', false)
      const r = await walk(w, [-2, 0, 4], [-2, 0, -4], { refuse: p => p.x === -2 })
      assert.deepStrictEqual(r.refused.map(p => p.toArray()), [[-2, 0, 0]])
      assert.ok(r.resets.includes('door_refused'))
      assert.ok(r.reached, 'reached')
      assert.strictEqual(r.clicks.filter(c => c.pos.x === -2).length, 1, 'clicked the refused door once')
    })

    it('does not click a door somebody else opened meanwhile', async () => {
      const w = hallway(version)
      door(w, 0, 0, 'north', 'left', false)
      const sim = simBot(w, new Vec3(0.5, 0, 4.5))
      // Opened by another player on the bot's second tick
      const step = sim.step
      sim.step = async () => {
        if (sim.tick === 1) w.door(0, 0, 0, 'north', 'left', true)
        await step()
      }
      const r = await walkTo(sim, new Vec3(0, 0, -4))
      assert.ok(r.reached, 'reached')
      assert.deepStrictEqual(r.clicks, [])
      assert.strictEqual(open(w, 0, 0, 0), 'true')
    })

    it('shuts an open door that walls the way, walks through, and opens it again', async () => {
      const w = hallway(version)
      // Open, facing east, hinge left: its panel lies across the hallway
      door(w, 0, 0, 'east', 'left', true)
      const r = await walk(w, [0, 0, 4], [0, 0, -4])
      assert.ok(r.reached, 'reached')
      assert.deepStrictEqual(r.bumps, [])
      assert.strictEqual(open(w, 0, 0, 0), 'true')
    })

    it('walks past an open door kept against the wall as it is', async () => {
      const w = hallway(version)
      door(w, 0, 0, 'north', 'left', true)
      const r = await walk(w, [0, 0, 4], [0, 0, -4])
      assert.ok(r.reached, 'reached')
      assert.deepStrictEqual(r.clicks, [])
      assert.deepStrictEqual(r.bumps, [])
      assert.strictEqual(open(w, 0, 0, 0), 'true')
    })

    it('goes through double doors', async () => {
      const w = carved(version, [-1, -6], [2, 6], line(0, -5, 1, 5))
      door(w, 0, 0, 'north', 'left', false)
      door(w, 1, 0, 'north', 'right', false)
      const r = await walk(w, [0, 0, 4], [1, 0, -4])
      assert.ok(r.reached, 'reached')
      assert.deepStrictEqual(r.bumps, [])
      assert.ok(open(w, 0, 0, 0) === 'false' && open(w, 1, 0, 0) === 'false', 'both shut behind')
    })

    it('turns a corner right behind a door without cutting it', async () => {
      const w = carved(version, [-1, -2], [5, 6], [...line(0, -1, 0, 5), ...line(1, -1, 4, -1)])
      door(w, 0, 0, 'north', 'left', false)
      const r = await walk(w, [0, 0, 4], [4, 0, -1])
      assert.ok(r.reached, 'reached')
      assert.deepStrictEqual(r.bumps, [])
    })

    for (const ceiling of [false, true]) {
      it(`comes at a door in a wall from aslant${ceiling ? ', under a low ceiling' : ''}`, async () => {
        const w = new World(version)
        w.fill([-6, 0, 0], [6, 2, 0], 'stone')
        if (ceiling) w.fill([-6, 2, -6], [6, 2, 6], 'stone')
        door(w, 0, 0, 'south', 'right', false)
        const r = await walk(w, [-3, 0, 4], [3, 0, -4])
        assert.ok(r.reached, 'reached')
        assert.deepStrictEqual(r.bumps, [])
      })
    }

    it('steps up from a slab floor into a doorway', async () => {
      const w = hallway(version)
      for (let z = -5; z <= 5; z++) if (z !== 0) w.set(0, -1, z, 'smooth_stone_slab', { type: 'bottom', half: 'bottom', waterlogged: false })
      door(w, 0, 0, 'north', 'left', false)
      const r = await walk(w, [0, 0, 4], [0, 0, -4])
      assert.ok(r.reached, 'reached')
      assert.deepStrictEqual(r.bumps, [])
    })

    it('walks over trapdoors as a floor, shut, without opening them', async () => {
      const pit = hallway(version)
      for (let z = -1; z <= 1; z++) {
        pit.set(0, -1, z, 'oak_trapdoor', { facing: 'north', half: 'top', open: false })
        for (let y = -4; y <= -2; y++) pit.set(0, y, z, 'air')
      }
      const a = await walk(pit, [0, 0, 4], [0, 0, -4])
      assert.ok(a.reached, 'reached over the pit')
      assert.deepStrictEqual(a.clicks, [])
      const low = hallway(version)
      for (let z = -1; z <= 1; z++) low.set(0, 0, z, 'oak_trapdoor', { facing: 'north', half: 'bottom', open: false })
      const b = await walk(low, [0, 0, 4], [0, 0, -4])
      assert.ok(b.reached, 'reached over the low ones')
      assert.deepStrictEqual(b.clicks, [])
      assert.deepStrictEqual(b.bumps, [])
    })

    it('opens a trapdoor overhead that is in the way, and walks under one that is not', async () => {
      const w = hallway(version)
      // Facing east it opens onto the hallway's side; facing north it would hang across the way
      w.set(0, 1, 0, 'oak_trapdoor', { facing: 'east', half: 'bottom', open: false })
      const r = await walk(w, [0, 0, 4], [0, 0, -4])
      assert.ok(r.reached, 'reached')
      assert.deepStrictEqual(r.bumps, [])
      const high = hallway(version)
      high.set(0, 1, 0, 'oak_trapdoor', { facing: 'north', half: 'top', open: false })
      const h = await walk(high, [0, 0, 4], [0, 0, -4])
      assert.ok(h.reached, 'reached under the high one')
      assert.deepStrictEqual(h.clicks, [])
    })

    it('goes through the gate in a fence line', async () => {
      const w = new World(version)
      // Before 1.13 the data has a fence's post only, not its arms; a wall stands in for the fence there
      for (let x = -8; x <= 8; x++) {
        if (w.b.legacy) w.set(x, 0, 0, 'stone')
        else w.set(x, 0, 0, 'oak_fence', { east: true, west: true, north: false, south: false })
      }
      w.set(0, 0, 0, 'oak_fence_gate', { facing: 'south', in_wall: false, open: false })
      const r = await walk(w, [0, 0, 4], [0, 0, -4])
      assert.ok(r.reached, 'reached')
      assert.deepStrictEqual(r.bumps, [])
      assert.deepStrictEqual(r.clicks.map(c => c.name), [r.clicks[0].name, r.clicks[0].name], 'opened, and shut behind')
      assert.strictEqual(open(w, 0, 0, 0), 'false')
    })

    it('never clicks an iron door, and goes round by a wooden one', async () => {
      const w = new World(version)
      w.fill([-6, 0, 0], [6, 2, 0], 'stone')
      door(w, 0, 0, 'south', 'left', false, 'iron_door')
      door(w, 4, 0, 'south', 'left', false)
      const r = await walk(w, [0, 0, 4], [0, 0, -4])
      assert.ok(r.reached, 'reached')
      assert.ok(r.clicks.every(c => !c.name.startsWith('iron_')), 'no iron clicked')
      assert.deepStrictEqual(r.bumps, [])
    })

    it('walks through an open door with canOpenDoors off, and never digs one', async () => {
      const w = hallway(version)
      door(w, 0, 0, 'north', 'left', true)
      const r = await walk(w, [0, 0, 4], [0, 0, -4], { movements: m => { m.canOpenDoors = false } })
      assert.ok(r.reached, 'reached')
      assert.deepStrictEqual(r.clicks, [])
      const shut = hallway(version)
      door(shut, 0, 0, 'north', 'left', false)
      // Digging is on, but only the door could be dug
      const sim = simBot(shut, new Vec3(0.5, 0, 4.5), { movements: m => { m.canOpenDoors = false } })
      const plan = sim.bot.pathfinder.getPathTo(sim.bot.pathfinder.movements, new (require('..').goals.GoalBlock)(0, 0, -4), 2000)
      assert.notStrictEqual(plan.status, 'success')
      assert.ok(plan.path.every(s => s.toBreak.length === 0), 'never digs the door')
    })
  })
}

describe('doors and the movements rules', () => {
  const GoalBlock = require('..').goals.GoalBlock
  function planThrough (version, rules) {
    const w = hallway(version)
    door(w, 0, 0, 'north', 'left', true)
    const sim = simBot(w, new Vec3(0.5, 0, 4.5), { movements: rules })
    return sim.bot.pathfinder.getPathTo(sim.bot.pathfinder.movements, new GoalBlock(0, 0, -4), 2000)
  }

  it('goes through an open door when nothing rules it out', () => {
    assert.strictEqual(planThrough('26.1').status, 'success')
  })

  it('keeps out of a door in blocksToAvoid, and does not dig it', () => {
    const plan = planThrough('26.1', m => {
      m.blocksToAvoid.add(m.bot.registry.blocksByName.oak_door.id)
    })
    assert.notStrictEqual(plan.status, 'success')
    assert.ok(plan.path.every(s => s.toBreak.length === 0), 'nothing dug')
  })

  for (const y of [0, 1]) {
    it(`keeps out of a door in a step exclusion area at its ${y === 0 ? 'lower' : 'upper'} half`, () => {
      const plan = planThrough('26.1', m => {
        m.exclusionAreasStep.push(b => b.position && b.position.x === 0 && b.position.y === y && b.position.z === 0 ? 1000 : 0)
      })
      assert.notStrictEqual(plan.status, 'success')
    })
  }
})

describe('door states before 1.13', () => {
  it('reads a trapdoor from its data as 1.12.2 minecraft-data shapes it', () => {
    const w = new World('1.12.2')
    const { Movements } = require('..')
    const bot = { registry: w.b.registry, blockAt: p => w.raw(p), game: { minY: 0 }, entity: { position: new Vec3(0, 0, 0) } }
    const m = new Movements(bot)
    const data = w.b.registry.blocksByName.trapdoor
    for (let id = data.minStateId; id <= data.maxStateId; id++) {
      const b = w.b.Block.fromStateId(id, 0)
      b.position = new Vec3(0, 0, 0)
      assert.deepStrictEqual(m.doorState(b).shapes, b.shapes, `trapdoor data ${id - data.minStateId}`)
    }
  })

  it('reads a door from both halves: facing and open below, hinge above', () => {
    const w = new World('1.12.2')
    const { Movements } = require('..')
    const bot = { registry: w.b.registry, blockAt: p => w.raw(p), game: { minY: 0 }, entity: { position: new Vec3(0, 0, 0) } }
    const m = new Movements(bot)
    const id = w.b.registry.blocksByName.wooden_door.minStateId
    // Lower: facing north (3), open (4). Upper: hinge right (1).
    w.set(0, 0, 0, id + 7)
    w.set(0, 1, 0, id + 9)
    for (const y of [0, 1]) {
      const props = m.doorState(w.raw({ x: 0, y, z: 0 })).getProperties()
      assert.deepStrictEqual([props.facing, props.open, props.hinge], ['north', true, 'right'])
    }
  })
})

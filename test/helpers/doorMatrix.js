// Every door, trapdoor and fence gate state in a walled hallway, approached from each side: the
// cases, what the geometry allows, and the checks run on the pathfinder's plan and on a walk.

const { World, simBot, walkTo, planTo, toggle, crossesPanel, blocksOf, OPENABLE, iron, kindOf, Vec3 } = require('./doorSim')

const SIDES = ['north', 'south', 'east', 'west']
const OUT = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] }
const RELEVANT = ['facing', 'open', 'half', 'hinge']

// The shapes at the door's place, its lower half first
const shapesIn = (w, n) => [0, 1].slice(0, n).map(y => JSON.stringify(w.block({ x: 0, y, z: 0 }).shapes)).join('|')
function shapesOf2 (version, states) {
  const w = new World(version)
  placeStates(w, states)
  return shapesIn(w, states.length)
}

/** The states to set at the door's place: the lower half, then a door's upper half. */
function statesOf (version, b, kind) {
  const { Block, legacy } = blocksOf(version)
  const out = []
  for (let id = b.minStateId; id <= b.maxStateId; id++) {
    if (kind !== 'door') {
      out.push([id])
      continue
    }
    if (legacy) {
      // The lower half's data has facing and open, the upper half's the hinge
      if ((id - b.minStateId) & 8) continue
      for (const hinge of [0, 1]) out.push([id, b.minStateId + (8 | hinge)])
      continue
    }
    const props = Block.fromStateId(id, 0).getProperties()
    if (props.half !== 'lower') continue
    out.push([id, Block.fromProperties(b.id, { ...props, half: 'upper' }, 0).stateId])
  }
  return out
}

function placeStates (w, states) {
  states.forEach((s, i) => w.set(0, i, 0, s))
}

/** Every door, trapdoor and gate block, each state that differs in shape or in a property that matters, from each side. */
function cases (version, only) {
  const { registry } = blocksOf(version)
  const out = []
  for (const b of registry.blocksArray) {
    if (!OPENABLE.test(b.name)) continue
    const kind = kindOf(b.name)
    if (only !== undefined && kind !== only) continue
    const seen = new Set()
    for (const states of statesOf(version, b, kind)) {
      const w = new World(version)
      placeStates(w, states)
      const props = w.doorProps(0, 0, 0)
      const rel = RELEVANT.filter(k => props[k] !== undefined).map(k => `${k}=${String(props[k])}`).join(',')
      const sig = `${rel}#${shapesIn(w, states.length)}`
      if (seen.has(sig)) continue
      seen.add(sig)
      if (!iron(b.name)) toggle(w, new Vec3(0, 0, 0), 0)
      const before = shapesOf2(version, states)
      for (const side of SIDES) {
        out.push({
          version,
          name: b.name,
          kind,
          states,
          side,
          physicsKey: `${kind}/${iron(b.name)}/${before}/${shapesIn(w, states.length)}/${side}`,
          label: `${b.name}[${rel}] from the ${side}`
        })
      }
    }
  }
  return out
}

/** A hallway one wide and two high through 0,0,0, along the approach, closed at both ends. */
function hallway (c) {
  const w = new World(c.version)
  const [ox, oz] = OUT[c.side]
  const alongX = ox !== 0
  for (let a = -4; a <= 4; a++) {
    for (const l of [-1, 0, 1]) {
      const [x, z] = alongX ? [a, l] : [l, a]
      w.set(x, 2, z, 'stone')
      if (l !== 0 || Math.abs(a) === 4) for (let y = 0; y <= 1; y++) w.set(x, y, z, 'stone')
    }
  }
  placeStates(w, c.states)
  return { world: w, start: new Vec3(ox * 3, 0, oz * 3), goal: new Vec3(-ox * 3, 0, -oz * 3) }
}

/** Whether a 0.6 by 1.8 box fits along the hallway through the door's place as it is: under a ceiling at 2, stepping up at most 0.6. */
function fits (w, side) {
  const lateral = OUT[side][0] !== 0 ? 2 : 0
  const shapes = []
  for (const y of [0, 1]) for (const s of w.block({ x: 0, y, z: 0 }).shapes) shapes.push([s[0], s[1] + y, s[2], s[3], s[4] + y, s[5]])
  const heights = [0, ...shapes.filter(s => s[4] <= 0.6).map(s => s[4])]
  for (const h of heights) {
    if (h + 1.8 > 2 + 1e-9) continue
    const blocking = shapes.filter(s => s[4] > h + 1e-6 && s[1] < h + 1.8 - 1e-6).map(s => [s[lateral], s[lateral + 3]])
    blocking.sort((a, b) => a[0] - b[0])
    let edge = 0
    let gap = 0
    for (const [lo, hi] of blocking) {
      gap = Math.max(gap, lo - edge)
      edge = Math.max(edge, hi)
    }
    gap = Math.max(gap, 1 - edge)
    if (gap >= 0.6 - 1e-6) return true
  }
  return false
}

/** The plan's checks: found exactly when the geometry allows, no panel crossed, no iron clicked, nothing dug. */
function judgePlan (c) {
  const { world, start, goal } = hallway(c)
  const asIs = fits(world, c.side)
  let expected = asIs
  if (!asIs && !iron(c.name)) {
    const after = world.clone()
    toggle(after, new Vec3(0, 0, 0), 0)
    expected = fits(after, c.side)
  }
  const sim = simBot(world, start.offset(0.5, 0, 0.5))
  const plan = planTo(sim, goal)
  const found = plan.status === 'success'
  const problems = []
  if (found !== expected) problems.push(`path ${found ? 'found' : 'not found'}, geometry says ${expected ? 'passable' : 'shut'}`)
  if (found) {
    const w = world.clone()
    let prev = { x: start.x, y: start.y, z: start.z, toPlace: [], toBreak: [] }
    for (const step of plan.path) {
      if (step.toBreak.length > 0) problems.push(`digs ${step.toBreak.map(p => `${p.x},${p.y},${p.z}`).join(' ')}`)
      for (const p of step.toPlace) {
        const b = w.block(p)
        if (iron(b.name)) problems.push(`clicks iron ${b.name}`)
        if (p.useOne) toggle(w, new Vec3(p.x, p.y, p.z), 0)
      }
      if (crossesPanel(w, prev, step)) problems.push(`crosses a panel from ${prev.x},${prev.z} to ${step.x},${step.z}`)
      prev = step
    }
    if (asIs && plan.path.some(s => s.toPlace.length > 0)) problems.push('clicks a door it could walk through')
  }
  return { c, expected, asIs, found, problems }
}

/** The walk's checks: the far side reached with no bump against panel or frame, no iron clicked. */
async function judgeWalk (c, expected) {
  const { world, start, goal } = hallway(c)
  const sim = simBot(world, start.offset(0.5, 0, 0.5))
  const r = await walkTo(sim, goal, 300)
  const problems = []
  const there = r.end.floored().equals(goal)
  if (expected && !there) problems.push(`stopped at ${r.end.x.toFixed(2)},${r.end.z.toFixed(2)}`)
  if (!expected && there) problems.push('got through a shut way')
  // A walk that gives up and plans again stands for 3.5 s
  if (r.stoppedTicks * 50 > 2000) problems.push(`stood still for ${r.stoppedTicks * 50} ms`)
  if (r.bumps.length > 0) problems.push(`${r.bumps.length} bumps, first at ${r.bumps[0].x.toFixed(2)},${r.bumps[0].z.toFixed(2)}`)
  for (const k of r.clicks) if (iron(k.name)) problems.push(`clicked iron ${k.name}`)
  return { c, problems, stoppedTicks: r.stoppedTicks, bumps: r.bumps.length, ticks: r.ticks, clicks: r.clicks.length }
}

module.exports = { cases, hallway, fits, judgePlan, judgeWalk }

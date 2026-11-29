// A small world and a bot that walks it with prismarine-physics and the real pathfinder, for door,
// trapdoor and gate tests with no server. The "server" here toggles a door a few ticks after a
// click, as the game does, or refuses to.

const { EventEmitter } = require('events')
const { performance } = require('perf_hooks')
const { Vec3 } = require('vec3')
const { pathfinder, Movements, goals } = require('../..')

const OPENABLE = /(^|_)(door|trapdoor|fence_gate)$/
const iron = name => name.startsWith('iron_')
const kindOf = name => /(^|_)trapdoor$/.test(name) ? 'trapdoor' : /(^|_)door$/.test(name) ? 'door' : 'gate'
const key = (x, y, z) => `${x},${y},${z}`

// Names from before 1.13
const LEGACY = { oak_door: 'wooden_door', oak_trapdoor: 'trapdoor', oak_fence_gate: 'fence_gate', oak_fence: 'fence', smooth_stone_slab: 'stone_slab' }

const byVersion = new Map()
function blocksOf (version) {
  if (!byVersion.has(version)) byVersion.set(version, loadBlocks(version))
  return byVersion.get(version)
}

function loadBlocks (version) {
  const registry = require('minecraft-data')(version)
  const Block = require('prismarine-block')(version)

  /** The first state of a block whose properties match the ones given that the block has. */
  function state (name, props = {}) {
    const data = registry.blocksByName[name] || registry.blocksByName[LEGACY[name]]
    if (!data) throw new Error(`no ${name} in ${version}`)
    let best = null
    let bestScore = -1
    for (let id = data.minStateId; id <= data.maxStateId; id++) {
      const p = Block.fromStateId(id, 0).getProperties()
      let score = 0
      let ok = true
      for (const [k, v] of Object.entries(props)) {
        if (p[k] === undefined) continue
        if (String(p[k]) === String(v)) score++
        else ok = false
      }
      if (ok && score > bestScore) {
        best = id
        bestScore = score
      }
    }
    return best
  }
  // Before 1.13 the game's shapes of a door, trapdoor or gate come from the state of the whole
  // door; the world here collides with those, as the game does (Movements.doorState)
  const legacy = registry.blocksByName.oak_door === undefined
  const Modern = legacy ? require('prismarine-block')('1.13.2') : null
  return { registry, Block, state, legacy, Modern }
}

/**
 * The state of a door, trapdoor or gate before 1.13, as a 1.13 block: a door's lower half has its
 * facing and whether it is open, the upper half its hinge (the game's block data, 1.8 to 1.12).
 */
function legacyState (Modern, b, other) {
  const meta = b.metadata
  let name = b.name
  let props
  if (kindOf(name) === 'door') {
    const upper = (meta & 8) !== 0
    const otherMeta = other && other.type === b.type ? other.metadata : (upper ? 0 : 8)
    const lower = upper ? otherMeta : meta
    const top = upper ? meta : otherMeta
    props = { facing: ['east', 'south', 'west', 'north'][lower & 3], half: upper ? 'upper' : 'lower', hinge: (top & 1) ? 'right' : 'left', open: (lower & 4) !== 0, powered: false }
    if (name === 'wooden_door') name = 'oak_door'
  } else if (kindOf(name) === 'trapdoor') {
    props = { facing: ['north', 'south', 'west', 'east'][meta & 3], half: (meta & 8) ? 'top' : 'bottom', open: (meta & 4) !== 0, powered: false, waterlogged: false }
    if (name === 'trapdoor') name = 'oak_trapdoor'
  } else {
    props = { facing: ['south', 'west', 'north', 'east'][meta & 3], in_wall: false, open: (meta & 4) !== 0, powered: false }
    if (name === 'fence_gate') name = 'oak_fence_gate'
  }
  return Modern.fromProperties(name, props, 0)
}

/** Blocks by place; stone below y 0 and air elsewhere unless set. */
class World {
  constructor (version) {
    this.version = version
    this.b = blocksOf(version)
    this.states = new Map()
    this.cache = new Map()
    this.stone = this.b.state('stone')
    this.air = this.b.state('air')
  }

  set (x, y, z, name, props) {
    const id = typeof name === 'number' ? name : this.stateOf(name, props)
    this.states.set(key(x, y, z), id)
    // A door's shapes depend on its other half before 1.13
    for (let d = -1; d <= 1; d++) this.cache.delete(key(x, y + d, z))
  }

  // A state by name and properties; before 1.13 a trapdoor or gate is found by the state the game reads from its data
  stateOf (name, props) {
    if (!this.b.legacy || !OPENABLE.test(name) || kindOf(name) === 'door') return this.b.state(name, props)
    const data = this.b.registry.blocksByName[name] || this.b.registry.blocksByName[LEGACY[name]]
    for (let id = data.minStateId; id <= data.maxStateId; id++) {
      const p = legacyState(this.b.Modern, this.b.Block.fromStateId(id, 0), null).getProperties()
      if (Object.entries(props).every(([k, v]) => p[k] === undefined || String(p[k]) === String(v))) return id
    }
    throw new Error(`no state of ${name} with ${JSON.stringify(props)}`)
  }

  /** Both halves of a door. */
  door (x, y, z, facing, hinge, open, name = 'oak_door') {
    if (!this.b.legacy) {
      this.set(x, y, z, name, { facing, hinge, half: 'lower', open, powered: false })
      this.set(x, y + 1, z, name, { facing, hinge, half: 'upper', open, powered: false })
      return
    }
    const id = (this.b.registry.blocksByName[name] || this.b.registry.blocksByName[LEGACY[name]]).minStateId
    this.set(x, y, z, id + ['east', 'south', 'west', 'north'].indexOf(facing) + (open ? 4 : 0))
    this.set(x, y + 1, z, id + 8 + (hinge === 'right' ? 1 : 0))
  }

  /** The properties of a door, trapdoor or gate as the game has them. */
  doorProps (x, y, z) {
    const b = this.raw({ x, y, z })
    if (!this.b.legacy) return b.getProperties()
    return this.legacy(b).getProperties()
  }

  legacy (b) {
    const upper = (b.metadata & 8) !== 0
    return legacyState(this.b.Modern, b, this.raw({ x: b.position.x, y: b.position.y + (upper ? -1 : 1), z: b.position.z }))
  }

  fill (from, to, name, props) {
    const id = this.b.state(name, props)
    for (let x = Math.min(from[0], to[0]); x <= Math.max(from[0], to[0]); x++) {
      for (let y = Math.min(from[1], to[1]); y <= Math.max(from[1], to[1]); y++) {
        for (let z = Math.min(from[2], to[2]); z <= Math.max(from[2], to[2]); z++) this.set(x, y, z, id)
      }
    }
  }

  stateAt (x, y, z) {
    const s = this.states.get(key(x, y, z))
    return s !== undefined ? s : y < 0 ? this.stone : this.air
  }

  // The block at a place, shared: for the physics, which only reads it
  block (v) {
    const x = Math.floor(v.x)
    const y = Math.floor(v.y)
    const z = Math.floor(v.z)
    const k = key(x, y, z)
    let b = this.cache.get(k)
    if (b === undefined) {
      b = this.b.Block.fromStateId(this.stateAt(x, y, z), 0)
      b.position = new Vec3(x, y, z)
      if (this.b.legacy && OPENABLE.test(b.name)) {
        b.shapes = this.legacy(b).shapes
      }
      this.cache.set(k, b)
    }
    return b
  }

  raw (v) {
    const b = this.b.Block.fromStateId(this.stateAt(v.x, v.y, v.z), 0)
    b.position = new Vec3(v.x, v.y, v.z)
    return b
  }

  // A block of its own, for the pathfinder's movements, which write on it
  fresh (v) {
    return Object.create(this.block(v))
  }

  clone () {
    const w = new World(this.version)
    for (const [k, v] of this.states) w.states.set(k, v)
    return w
  }
}

const OPPOSITE = { north: 'south', south: 'north', east: 'west', west: 'east' }
function facingOf (yaw) {
  const dx = -Math.sin(yaw)
  const dz = -Math.cos(yaw)
  return Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 'east' : 'west') : dz > 0 ? 'south' : 'north'
}

/** Flips a door (both halves), trapdoor or gate as a hand does on the game's server; the places changed. */
function toggle (world, pos, yaw) {
  const b = world.block(pos)
  if (!OPENABLE.test(b.name) || iron(b.name)) return []
  const props = b.getProperties()
  const open = String(props.open) !== 'true'
  const Block = world.b.Block
  if (kindOf(b.name) === 'door') {
    const upper = world.b.legacy ? (b.metadata & 8) !== 0 : String(props.half) === 'upper'
    const lowerY = upper ? pos.y - 1 : pos.y
    const out = []
    for (const y of [lowerY, lowerY + 1]) {
      const half = world.block(new Vec3(pos.x, y, pos.z))
      if (half.name !== b.name) continue
      if (world.b.legacy) {
        // Before 1.13 only the lower half holds open, in bit 4 of its data
        if (y === lowerY) world.set(pos.x, y, pos.z, half.stateId ^ 4)
        out.push(new Vec3(pos.x, y, pos.z))
        continue
      }
      world.set(pos.x, y, pos.z, Block.fromProperties(half.type, { ...half.getProperties(), open }, 0).stateId)
      out.push(new Vec3(pos.x, y, pos.z))
    }
    return out
  }
  if (world.b.legacy) {
    // Bit 4 is open for both; a gate opened turns away from the player, its facing in bits 1 and 2
    let meta = b.metadata ^ 4
    if (kindOf(b.name) === 'gate' && open) {
      const facing = ['south', 'west', 'north', 'east']
      const now = facing[meta & 3]
      const player = facingOf(yaw)
      if (OPPOSITE[player] === now) meta = (meta & ~3) | facing.indexOf(player)
    }
    world.set(pos.x, pos.y, pos.z, (b.type << 4) | meta)
    return [pos.clone()]
  }
  const next = { ...props, open }
  if (kindOf(b.name) === 'gate' && open) {
    // A gate opens away from the player: it turns to face the player's way when it faced them
    const facing = facingOf(yaw)
    if (OPPOSITE[facing] === props.facing) next.facing = facing
  }
  world.set(pos.x, pos.y, pos.z, Block.fromProperties(b.type, next, 0).stateId)
  return [pos.clone()]
}

// prismarine-physics builds the bot's box from its position each tick, and a bot stopped against a
// block can end up a rounding error inside the next block along, where it then catches. The game
// allows for that; these do the same while a walk here runs, so a test sees the walk, not the error.
const AABB = require('prismarine-physics/lib/aabb')
const EPS = 1e-7
const rounding = {
  computeOffsetX (other, offset) {
    if (other.maxY > this.minY + EPS && other.minY < this.maxY - EPS && other.maxZ > this.minZ + EPS && other.minZ < this.maxZ - EPS) {
      if (offset > 0 && other.maxX <= this.minX + EPS) return Math.min(Math.max(0, this.minX - other.maxX), offset)
      if (offset < 0 && other.minX >= this.maxX - EPS) return Math.max(Math.min(0, this.maxX - other.minX), offset)
    }
    return offset
  },
  computeOffsetY (other, offset) {
    if (other.maxX > this.minX + EPS && other.minX < this.maxX - EPS && other.maxZ > this.minZ + EPS && other.minZ < this.maxZ - EPS) {
      if (offset > 0 && other.maxY <= this.minY + EPS) return Math.min(Math.max(0, this.minY - other.maxY), offset)
      if (offset < 0 && other.minY >= this.maxY - EPS) return Math.max(Math.min(0, this.maxY - other.minY), offset)
    }
    return offset
  },
  computeOffsetZ (other, offset) {
    if (other.maxX > this.minX + EPS && other.minX < this.maxX - EPS && other.maxY > this.minY + EPS && other.minY < this.maxY - EPS) {
      if (offset > 0 && other.maxZ <= this.minZ + EPS) return Math.min(Math.max(0, this.minZ - other.maxZ), offset)
      if (offset < 0 && other.minZ >= this.maxZ - EPS) return Math.max(Math.min(0, this.maxZ - other.minZ), offset)
    }
    return offset
  }
}
const exact = {}
for (const k of Object.keys(rounding)) exact[k] = AABB.prototype[k]

// The clock the pathfinder reads: ticks gone by, plus the real time spent in the current tick
let simMs = 0
let tickStartedAt = 0
const realNow = performance.now.bind(performance)
function useSimClock () {
  performance.now = () => simMs + (realNow() - tickStartedAt)
  Object.assign(AABB.prototype, rounding)
}
function useRealClock () {
  performance.now = realNow
  Object.assign(AABB.prototype, exact)
}

/**
 * A bot standing at `at` in `world`, with the pathfinder. Options: `latency`, ticks from a click to
 * the server's answer (2); `refuse(pos)`, places where the server never changes a door;
 * `movements(m)`, to set up the movements.
 */
function simBot (world, at, options = {}) {
  const latency = options.latency ?? 2
  const { registry } = world.b
  const clicks = []
  const due = []
  const physicsWorld = { getBlock: v => world.block(v) }
  const { Physics, PlayerState } = require('prismarine-physics')
  const physics = Physics(registry, physicsWorld)
  const control = { forward: false, back: false, left: false, right: false, jump: false, sprint: false, sneak: false }
  const bot = new EventEmitter()
  const sim = { bot, world, clicks, tick: 0 }
  Object.assign(bot, {
    username: 'sim',
    version: world.version,
    registry,
    entity: {
      id: 1,
      type: 'player',
      name: 'player',
      position: at.clone(),
      velocity: new Vec3(0, 0, 0),
      onGround: true,
      yaw: 0,
      pitch: 0,
      height: 1.8,
      width: 0.6,
      effects: {},
      attributes: {},
      isInWater: false,
      isInLava: false,
      isInWeb: false,
      isCollidedHorizontally: false,
      isCollidedVertically: true,
      elytraFlying: false
    },
    jumpTicks: 0,
    jumpQueued: false,
    physicsEnabled: true,
    entities: {},
    players: {},
    game: { gameMode: 'survival', dimension: 'overworld', minY: -64, height: 384, difficulty: 'peaceful' },
    heldItem: null,
    inventory: { slots: new Array(46).fill(null), items: () => [], emptySlotCount: () => 36 },
    controlState: control,
    setControlState: (k, v) => { control[k] = v },
    getControlState: k => control[k] === true,
    clearControlStates: () => { for (const k of Object.keys(control)) control[k] = false },
    look: async (yaw, pitch) => {
      bot.entity.yaw = yaw
      bot.entity.pitch = pitch
    },
    lookAt: async p => {
      const e = bot.entity.position.offset(0, 1.62, 0)
      const d = p.minus(e)
      bot.entity.yaw = Math.atan2(-d.x, -d.z)
      bot.entity.pitch = Math.atan2(d.y, Math.sqrt(d.x * d.x + d.z * d.z))
    },
    blockAt: v => world.fresh(v),
    physics,
    activateBlock: async block => {
      const pos = block.position.clone()
      const eye = bot.entity.position.offset(0, 1.62, 0)
      const near = new Vec3(Math.max(pos.x, Math.min(eye.x, pos.x + 1)), Math.max(pos.y, Math.min(eye.y, pos.y + 1)), Math.max(pos.z, Math.min(eye.z, pos.z + 1)))
      const reach = eye.distanceTo(near)
      clicks.push({ pos, name: world.block(pos).name, tick: sim.tick, reach })
      await bot.lookAt(pos.offset(0.5, 0.5, 0.5))
      if (!(options.refuse && options.refuse(pos)) && reach <= 4.5) due.push({ at: sim.tick + latency, pos, yaw: bot.entity.yaw })
    },
    swingArm: () => {},
    equip: async () => {},
    dig: async () => { throw new Error('no digging here') },
    stopDigging: () => {},
    placeBlock: async () => { throw new Error('no placing here') },
    waitForTicks: async () => {}
  })
  pathfinder(bot)
  bot.pathfinder.thinkTimeout = 10000
  bot.pathfinder.tickTimeout = 5000
  const m = new Movements(bot)
  // Digging is on, but the stone the tests build with stays: only a door could be dug
  m.canDig = true
  m.blocksCantBreak.add(registry.blocksByName.stone.id)
  m.canOpenDoors = true
  m.allowSprinting = true
  m.allow1by1towers = false
  m.scafoldingBlocks = []
  if (options.movements) options.movements(m)
  bot.pathfinder.setMovements(m)

  sim.step = async () => {
    tickStartedAt = realNow()
    for (let i = due.length - 1; i >= 0; i--) {
      const d = due[i]
      if (d.at > sim.tick) continue
      due.splice(i, 1)
      const old = world.clone()
      for (const p of toggle(world, d.pos, d.yaw)) bot.emit('blockUpdate', old.block(p), world.block(p))
    }
    const state = new PlayerState(bot, control)
    physics.simulatePlayer(state, physicsWorld)
    state.apply(bot)
    bot.emit('physicsTick')
    sim.tick++
    simMs += 50
    for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve))
  }
  return sim
}

// Whether the bot's feet are inside a door, trapdoor or gate, as when a trapdoor it stands in is
// shut under it: the physics then stops the bot for a tick, and that is not the walk's fault
function insideDoor (world, p) {
  const b = world.block(p)
  if (!OPENABLE.test(b.name)) return false
  const y = p.y - Math.floor(p.y)
  return b.shapes.some(s => s[1] < y - 1e-6 && s[4] > y + 1e-6 &&
    Math.floor(p.x) + s[0] < p.x + 0.3 && Math.floor(p.x) + s[3] > p.x - 0.3 && Math.floor(p.z) + s[2] < p.z + 0.3 && Math.floor(p.z) + s[5] > p.z - 0.3)
}

/**
 * Walks to the block `to` (GoalBlock), tick by tick, for at most `maxTicks`. Counts the ticks
 * the bot stood still on the way (after it first moved, before it got there) and the ticks the
 * physics stopped it against something beside it.
 */
async function walkTo (sim, to, maxTicks = 400, options = {}) {
  useSimClock()
  try {
    const { bot } = sim
    let reached = false
    const refused = []
    const resets = []
    const onReached = () => { reached = true }
    const onRefused = p => refused.push(p)
    const onReset = r => resets.push(r)
    bot.on('goal_reached', onReached)
    bot.on('door_refused', onRefused)
    bot.on('path_reset', onReset)
    bot.pathfinder.setGoal(new goals.GoalBlock(to.x, to.y, to.z))
    let moved = false
    let stoppedTicks = 0
    const bumps = []
    const start = sim.tick
    for (;;) {
      if (reached || sim.tick - start >= maxTicks) break
      await sim.step()
      const e = bot.entity
      if (e.isCollidedHorizontally && !insideDoor(sim.world, e.position)) bumps.push(e.position.clone())
      if (options.trace) options.trace(sim, e)
      const speed = Math.hypot(e.velocity.x, e.velocity.z)
      if (speed > 0.05) moved = true
      else if (moved && !reached) stoppedTicks++
    }
    bot.off('goal_reached', onReached)
    bot.off('door_refused', onRefused)
    bot.off('path_reset', onReset)
    // A few more ticks, for whatever the walk does once there
    for (let i = 0; i < 20; i++) await sim.step()
    bot.pathfinder.setGoal(null)
    return { reached, ticks: sim.tick - start, stoppedTicks, bumps, clicks: [...sim.clicks], refused, resets, end: bot.entity.position.clone() }
  } finally {
    useRealClock()
  }
}

/** The pathfinder's plan from where the bot stands, with no walking. */
function planTo (sim, to) {
  const pf = sim.bot.pathfinder
  return pf.getPathTo(pf.movements, new goals.GoalBlock(to.x, to.y, to.z), 5000)
}

// The cell a step's point stands in: a point on a slab or a trapdoor is in the cell above the block under it
const cellY = y => Math.ceil(y - 1e-6)

/**
 * Whether the bot's box, moved in a straight line from the middle of one cell to the middle of the
 * next, meets a full-height thin part (a panel or a closed gate) on the way. The world is as it is
 * once the step's clicks are done.
 */
function crossesPanel (world, a, b) {
  const half = 0.299
  const ax = Math.floor(a.x) + 0.5
  const az = Math.floor(a.z) + 0.5
  const bx = Math.floor(b.x) + 0.5
  const bz = Math.floor(b.z) + 0.5
  const y0 = Math.min(cellY(a.y), cellY(b.y))
  for (let t = 0; t <= 1.0001; t += 0.05) {
    const px = ax + (bx - ax) * t
    const pz = az + (bz - az) * t
    for (let x = Math.floor(px - half); x <= Math.floor(px + half); x++) {
      for (let z = Math.floor(pz - half); z <= Math.floor(pz + half); z++) {
        for (let y = y0; y <= y0 + 1; y++) {
          const blk = world.block({ x, y, z })
          if (!OPENABLE.test(blk.name)) continue
          for (const s of blk.shapes) {
            if (!(s[1] <= 0.001 && s[4] >= 0.999)) continue
            if (x + s[0] < px + half && x + s[3] > px - half && z + s[2] < pz + half && z + s[5] > pz - half) return true
          }
        }
      }
    }
  }
  return false
}

module.exports = { World, simBot, walkTo, planTo, toggle, crossesPanel, blocksOf, OPENABLE, iron, kindOf, key, Vec3 }

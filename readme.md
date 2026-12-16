# Mineflayer-pathfinder

[![npm version](https://badge.fury.io/js/mineflayer-pathfinder.svg)](https://badge.fury.io/js/mineflayer-pathfinder) ![npm](https://img.shields.io/npm/dt/mineflayer-pathfinder) [![Try it on gitpod](https://img.shields.io/badge/try-on%20gitpod-brightgreen.svg)](https://gitpod.io/#https://github.com/PrismarineJS/mineflayer-pathfinder) [![Issue Hunt](https://github.com/BoostIO/issuehunt-materials/blob/master/v1/issuehunt-shield-v1.svg)](https://issuehunt.io/r/PrismarineJS/mineflayer-pathfinder)

Pathfinding plugin for the Minecraft Bot API [Mineflayer](https://github.com/PrismarineJS/mineflayer). Create static, dynamic or composite goals to navigate Minecraft terrain fully autonomously.

Mostly stable. Feel free to contribute by making suggestions or posting issues.

## Install

```bash
npm install mineflayer-pathfinder
```

## Tutorial & Explanation

For a basic explanation of how to use mineflayer-pathfinder, you can read [this tutorial](./examples/tutorial/goalsExplained.md).

## Video Tutorials

For a video tutorial explaining the usage of mineflayer-pathfinder, you can watch the following Youtube videos:

[<img src="https://img.youtube.com/vi/UWGSf08wQSc/0.jpg" alt="part 1" width="200">](https://www.youtube.com/watch?v=UWGSf08wQSc)
[<img src="https://img.youtube.com/vi/ssWE0kXDGJE/0.jpg" alt="part 2" width="200">](https://www.youtube.com/watch?v=ssWE0kXDGJE)

## Example

```js
const mineflayer = require('mineflayer')
const pathfinder = require('mineflayer-pathfinder').pathfinder
const Movements = require('mineflayer-pathfinder').Movements
const { GoalNear } = require('mineflayer-pathfinder').goals
const bot = mineflayer.createBot({ username: 'Player' })

bot.loadPlugin(pathfinder)

bot.once('spawn', () => {
  const defaultMove = new Movements(bot)
  
  bot.on('chat', function(username, message) {
  
    if (username === bot.username) return

    const target = bot.players[username] ? bot.players[username].entity : null
    if (message === 'come') {
      if (!target) {
        bot.chat('I don\'t see you !')
        return
      }
      const p = target.position

      bot.pathfinder.setMovements(defaultMove)
      bot.pathfinder.setGoal(new GoalNear(p.x, p.y, p.z, 1))
    } 
  })
})
```

## Features
 * Optimized and modernized A* pathfinding
 * Complexe goals can be specified (inspired by [baritone goals](https://github.com/cabaletta/baritone/blob/master/FEATURES.md#goals) )
 * Customizable movements generator
 * Each movement can have a different cost
 * Can break/place blocks as part of its deplacement
 * Automatically update path when environment change
 * Long distance paths
 * Can swim
 * Can avoid entities
 * Modular and easily extendable with different behavior

## API
Considering there are a lot of deep changes that are being worked on, it could take some time before it's done

Also, **for now**, there is only the `pathfinder` module, `movements` and `goals` still need to be done


# Functions:

### bot.pathfinder.goto(goal, options)
Returns a Promise with the path result. Resolves when the goal is reached. Rejects on error.
 * `goal` - Goal instance
 * `options` - optional watchdog settings:
   * `timeout` - number of milliseconds to wait for the goal to be reached. If it is not reached in time, the Promise rejects with an error named `Timeout`, pathfinding is stopped and all of goto's listeners and timers are cleaned up. No limit by default.
   * `stallTimeout` - number of milliseconds without meaningful progress toward the goal before the Promise rejects with an error named `StallTimeout` and pathfinding is stopped. No limit by default.
 * Both timeout options must be non-negative finite numbers; any other value makes the returned Promise reject with a `TypeError` without registering listeners or timers.
 * Progress is measured from what the bot actually does, so slow movement and detours do not look like a stall: the stall timer is reset when the bot moves at least 0.1 blocks from where it last made progress, when the goal's `heuristic` for the bot's position improves by at least 0.1, or while the pathfinder reports it is mining or building. `path_update` events while the first path is being computed also count, but repeated updates from replanning after a path exists are not progress on their own.
 * The watchdog is deliberately lenient so slow movement and detours are not cut off: any movement of at least 0.1 blocks counts as progress. A bot that keeps oscillating in place, or one that stays in the mining/building state, can therefore keep resetting the stall timer. Set `timeout` as a hard upper bound when that matters.

### bot.pathfinder.bestHarvestTool(block)
Returns the best harvesting tool in the inventory for the specified block.
 * `Returns` - `Item` instance or `null`
 * `block` - Block instance

### bot.pathfinder.getPathTo(movements, goal, timeout)
 * `Returns` - The path
 * `movements` - Movements instance
 * `goal` - Goal instance
 * `timeout` - number (optional, default `bot.pathfinder.thinkTimeout`)

### bot.pathfinder.getPathFromTo* (movements, startPos, goal, options = {})
Returns a Generator. The generator computes the path for as longs as no full path is found or `options.timeout` is reached. 
The generator will block the event loop until a path is found or `options.tickTimeout` (default to 50ms) is reached.
 * `Returns` - A generator instance. See [MDN function*](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/function*).
 * `movements` - Movements instance
 * `startPos` - A Vec3 instance. The starting position to base the path search from. 
 * `goal` - Goal instance
 * `options` - A optional options object contains:
   * `optimizePath` - Boolean Optional. Optimize path for shortcuts like going to the next node in a strait line instead walking only diagonal or along axis.
   * `resetEntityIntersects` - Boolean Optional. Reset the `entityIntersections` index for `movements`. Default: true
   * `timeout` - Number Optional. Total computation timeout.
   * `tickTimeout` - Number Optional. Maximum amount off time before yielding.
   * `searchRadius` - Number Optional. Max distance to search.
   * `startMove` - instance of Move Optional. A optional starting position as a Move. Replaces `startPos` as the starting position.

### bot.pathfinder.setGoal(Goal, dynamic)
 * `goal` - Goal instance
 * `dynamic` - boolean (optional, default false)
 
### bot.pathfinder.setMovements(movements)
Assigns the movements config.
 * `movements` - Movements instance

### bot.pathfinder.stop()
Stops pathfinding as soon as the bot has reached the next node in the path (this prevents the bot from stopping mid-air). Emits `path_stop` when called.
Note: to force stop immediately, use `bot.pathfinder.setGoal(null)`

### bot.pathfinder.isMoving()
A function that checks if the bot is currently moving.
 * `Returns` - boolean

### bot.pathfinder.isMining()
A function that checks if the bot is currently mining blocks.
 * `Returns` - boolean

### bot.pathfinder.isBuilding()
A function that checks if the bot is currently placing blocks.
 * `Returns` - boolean

# Properties:
### bot.pathfinder.thinkTimeout
Think Timeout in milliseconds.
 * `Default` - `5000`

### bot.pathfinder.tickTimeout
How many milliseconds per tick are allocated to thinking.
 * `Default` - `40`

### bot.pathfinder.searchRadius
The search limiting radius, in blocks, if `-1` the search is not limited by distance.
 * `Default` - `-1`

# Human-like walking

`createHuman(bot, options)` returns a controller that walks routes the way a player does. The pathfinder only plans the route; the controller then follows it by pure pursuit (corners become curves, the bot never snaps to block centres), turns the head in discrete mouse-like gestures on the 0.15° sensitivity grid, starts sprinting and sprint-jumping with human delays and rates, and coasts to a stop at the goal instead of braking on it. Reaction time, base pitch, glances and strafing are per-bot personality traits drawn from a seed. It walks, steps up single blocks and drops down; it does not dig, place, swim or parkour.

```js
const { createHuman } = require('mineflayer-pathfinder')

const human = createHuman(bot, { seed: 42 })
await human.walkTo(new Vec3(10.5, 64, -20.5), { faceAt: npc.position.offset(0, 1.62, 0) })
```

### createHuman(bot, options)
 * `bot` - the bot; the pathfinder plugin is loaded if it is not yet
 * `options` - optional:
   * `seed` - number; the same seed reproduces the same personality and noise
   * `personality` - overrides for any trait listed under `human.personality`
   * `movements` - Movements instance used for planning (default: a walking-only instance that does not dig, place, tower or parkour)
   * `thinkTimeout` - planning timeout in ms (default: `bot.pathfinder.thinkTimeout`)
   * `setback` - `false` to disable the setback guard, or overrides for `{ trip: 3, window: 2500, hold: 8000, quiet: 3000 }`: `trip` forced moves (server teleports, see mineflayer's `forcedMove`) within `window` ms end the walk in progress with `setback`, release the controls and hold the controller for `hold` ms; the hold ends only after `quiet` ms without a forced move and with the bot on the ground
 * `Returns` - a `Human`

### human.walkTo(goal, options)
Walks to `goal` (a Vec3 at feet level) and returns a Promise that resolves once the bot has come to a stop there. The goal is `goal`'s block column within a block of its level. Planning runs in tick-sized slices and never blocks the event loop for longer than one. A goal the search cannot reach is walked as far as the closest reachable point before the Promise rejects with `no path`. Also rejects with `stuck`, `walk timed out`, `head did not settle` (see `faceAt`), `superseded` (a newer `walkTo` was issued), `stopped` or `setback` (the setback guard holds the controller; see `human.held`). The controller drives the bot from physics ticks, so with `bot.physicsEnabled` set to `false` it cannot move it at all and rejects straight away instead of standing still until the timeout. A `walkTo` for the goal already in flight (within half a block) with the same options returns that walk's Promise instead of superseding it, so re-issuing a goal on a timer keeps the walk going; different options supersede it. `stop()` ends the walk in flight, so a `walkTo` issued right after it starts fresh.
 * `options` - optional:
   * `radius` - stop within this distance of the goal (default: the personality's `stopRadius`)
   * `timeout` - ms (default `60000`)
   * `faceAt` - Vec3 to look at once arrived (an entity's eyes, a block); the Promise resolves after the look settles, and rejects with `head did not settle` if physics ticks stop before it does (a kick, an unloaded chunk, `bot.physicsEnabled = false`)

### human.lookAt(point, options)
Turns the head to `point` after a reaction delay and resolves once it has settled. Rejects straight away when `bot.physicsEnabled` is `false`, because the head only moves on a physics tick. Rejects with `setback` while `human.held` is true. Rejects with `head did not settle` if physics ticks stop before it does (a kick, an unloaded chunk, `bot.physicsEnabled` turned off mid-look): the wait is capped at `settleMs + 2000` ms.
 * `options.settleMs` - how long the head must be still (default `300`)

### human.stop()
Aborts the walk in progress (its Promise rejects with `stopped`) and releases the head.

### human.active
Set to `false` to suspend the controller without dropping its state.

### human.held
`true` while the setback guard holds the controller: `walkTo` and `lookAt` reject with `setback` until the server has stopped forcing the bot's position. A server that keeps teleporting a player counts every answer against it, so the controller stands still instead of walking through the corrections.

### human.route
Waypoints of the walk in progress, or of the last one.

### human.personality
The traits in use: `basePitch` (radians, positive looks down), `turnTime` (gesture duration scale, 1 = median), `sprints`, `sprintDelay` (s), `jumpRate` (sprint-jumps/s, 0 = never), `lookAhead` (blocks), `stopRadius` (blocks), `reaction` (s), `glanceRate` (glances/s, 0 = never), `strafe` (probability), `deadband` (radians of steering error tolerated before the next correction).

# Movement class
This class configures how pathfinder plans its paths. It configures things like block breaking or different costs for moves. This class can be extended to add or change how pathfinder calculates its moves.

## Usage
Pathfinder instantiates the default movement class by itself if no instance is specified. If you want to change values you should create a new instance of the Movements class, change it's values and set it as pathfinders new movement class. 
### Example:
```js
const { Movements } = require('mineflayer-pathfinder') // Import the Movements class from pathfinder

bot.once('spawn', () => {
  // A new movement instance for specific behavior
  const defaultMove = new Movements(bot)

  defaultMove.allow1by1towers = false // Do not build 1x1 towers when going up
  defaultMove.canDig = false // Disable breaking of blocks when pathing 
  defaultMove.scafoldingBlocks.push(bot.registry.itemsByName['netherrack'].id) // Add nether rack to allowed scaffolding items
  bot.pathfinder.setMovements(defaultMove) // Update the movement instance pathfinder uses

  // Do pathfinder things
  // ...
})
```

## Movements class default properties
Movement class properties and their default values.
### canDig
Boolean to allow breaking blocks.
* Default `true`

### digCost
Additional cost for breaking blocks.
* Default - `1`

### placeCost
Additional cost for placing blocks.
* Default - `1`

### maxDropDown
Max drop down distance. Only considers drops that have blocks to land on.
* Default - `4`

### infiniteLiquidDropdownDistance
Option to ignore maxDropDown distance when the landing position is in water.
* Default - `true`

### liquidCost
Additional cost for interacting with liquids.
* Default - `1`

### entityCost
Additional cost for moving through an entity hitbox (besides passable ones).
* Default - `1`

### dontCreateFlow
Do not break blocks that touch liquid blocks.
* Default - `true`

### dontMineUnderFallingBlock
Do not break blocks that have a gravityBlock above.
* Default - `true`

### allow1by1towers
Allow pillaring up on 1x1 towers.
* Default - `true`

### allowFreeMotion
Allow to walk to the next node/goal in a straight line if terrain allows it.
* Default - `false`

### allowParkour
Allow parkour jumps like jumps over gaps bigger then 1 block.
* Default - `true`

### allowSprinting
Allow sprinting when moving.
* Default - `true`

### allowEntityDetection
Test for entities that may obstruct path or prevent block placement. Grabs updated entities every new path.
* Default - `true`

### entitiesToAvoid
Set of entities (by bot.registry name) to completely avoid when using entity detection.
* instance of `Set`

### passableEntities
Set of entities (by bot.registry name) to ignore when using entity detection.
* instance of `Set`
* Default - See lib/passableEntities.json

### interactableBlocks
Set of blocks (by bot.registry name) that pathfinder should not attempt to place blocks or 'right click' on.
* instance of `Set`
* Default - See lib/interactable.json

### blocksCantBreak
Set of block id's pathfinder cannot break. Includes chests and all unbreakable blocks.
* instance of `Set`

### blocksToAvoid
Set of block id's to avoid.
* instance of `Set`

### liquids
Set of liquid block id's, including water-containing plants and bubble columns when supported by the Minecraft version. Waterlogged blocks are additionally classified as liquid from their block state.
* instance of `Set`

### climbables
Set of block id's that are climable. Note: Currently unused as pathfinder cannot use climables.
* instance of `Set`

### replaceables
Set of block id's that can be replaced when placing blocks.
* instance of `Set`

### scafoldingBlocks
Array of item id's that can be used as scaffolding blocks.
* Default - `[<scaffoldingItems>]`

### gravityBlocks
Set of block id's that can fall on bot's head.
* instance of `Set`

### fences
Set of block id's that are fences or blocks that have a collision box taller then 1 block.
* instance of `Set`

### carpets
Set of all carpet block id's or blocks that have a collision box smaller then 0.1. These blocks are considered safe to walk in.
* instance of `Set`

### exclusionAreasStep
An array of functions that define an area or block to be step on excluded. Every function in the array is parsed the Block the bot is planing to step on. Each function should return a positive number (includes 0) that defines extra cost for that specific Block. 0 means no extra cost, 100 means it is impossible for pathfinder to consider this move.
* Array of functions `(block: Block) => number`

### exclusionAreasBreak
An array of functions that define an area or block to be break excluded. Every function in the array is parsed the Block the bot is planing to break. Each function should return a positive number (includes 0) that defines extra cost for that specific Block. 0 means no extra cost, 100 means it is impossible for pathfinder to consider this move.
* Array of functions `(block: Block) => number`

### exclusionAreasPlace
An array of functions that define an area to be block placement excluded. Every function in the array is parsed the current Block the bot is planing to place a block inside (should be air or a replaceable block most of the time). Each function should return a positive number (includes 0) that defines extra cost for that specific Block. 0 means no extra cost, 100 makes it impossible for pathfinder to consider this move.
* Array of functions `(block: Block) => number`

### entityIntersections
A dictionary of the number of entities intersecting each floored block coordinate. Updated automatically for each path, but you may mix in your own entries before calculating a path if desired (generally for testing). To prevent this from being cleared automatically before generating a path,s see the [path gen options](#botpathfindergetpathfromto-movements-startpos-goal-options--). 
* Formatted entityIntersections['x,y,z'] = #ents
* Dictionary of costs `{string: number}`

### canOpenDoors
Enable feature to open Fence Gates. Unreliable and known to be buggy.
* Default - `false`

# Events:

### goal_reached
Called when the goal has been reached. Not called for dynamic goals.

### path_update
Called whenever the path is recalculated. Status may be:
 * `success` a path has been found
 * `partial` a partial path has been found, computations will continue next tick
 * `timeout` timed out
 * `noPath` no path was found

### goal_updated
Called whenever a new goal is assigned to the pathfinder.

### path_reset
Called when the path is reset, with a reason:
 * `goal_updated`
 * `movements_updated`
 * `block_updated`
 * `chunk_loaded`
 * `goal_moved`
 * `dig_error`
 * `no_scaffolding_blocks`
 * `place_error`
 * `stuck`

 ### path_stop
 Called when the pathing has been stopped by `bot.pathfinder.stop()`

# Goals:

### Goal
Abstract Goal class. Do not instantiate this class. Instead extend it to make a new Goal class.

Has abstract methods:
 - `heuristic(node)`
   * `node` - A path node
   * Returns a heuristic number value for a given node. Must be admissible – meaning that it never overestimates the actual cost to get to the goal.
 - `isEnd(node)`
   * `node`
   * Returns a boolean value if the given node is a end node. 

Implements default methods for:
 - `isValid()`
   * Always returns `true`
 - `hasChanged(node)`
   * `node` - A path node
   * Always returns `false`

### GoalBlock(x, y, z)
One specific block that the player should stand inside at foot level
 * `x` - Integer
 * `y` - Integer
 * `z` - Integer

### GoalNear(x, y, z, range)
A block position that the player should get within a certain radius of
 * `x` - Integer
 * `y` - Integer
 * `z` - Integer
 * `range` - Integer
 
### GoalXZ(x, z)
Useful for long-range goals that don't have a specific Y level
 * `x` - Integer
 * `z` - Integer

### GoalNearXZ(x, z, range)
Useful for finding builds that you don't have an exact Y level for, just an approximate X and Z level.
 * `x` - Integer
 * `z` - Integer
 * `range` - Integer

### GoalY(y)
Get to a Y level.
 * `y` - Integer


### GoalGetToBlock(x, y, z)
Don't get into the block, but get directly adjacent to it. Useful for chests.
 * `x` - Integer
 * `y` - Integer
 * `z` - Integer

### GoalCompositeAny(Array\<Goal>?)
A composite of many goals, any one of which satisfies the composite.
For example, a GoalCompositeAny of block goals for every oak log in loaded
chunks would result in it pathing to the easiest oak log to get to.
 * `Array` - Array of goals

### GoalCompositeAll(Array\<Goal>?)
A composite of multiple goals, requiring all of them to be satisfied.
 * `Array` - Array of goals

### GoalInvert(goal)
Inverts the goal.
 * `goal` - Goal to invert

### GoalFollow(entity, range)
Follows an entity.
 * `entity` - Entity instance
 * `range` - Integer

### GoalPlaceBlock(pos, world, options)
Position the bot in order to place a block.
 * `pos` - Vec3 the position of the placed block
 * `world` - the world of the bot (Can be accessed with `bot.world`)
 * `options` - object containing all optionals properties:
   * `range` - maximum distance from the clicked face
   * `faces` - the directions of the faces the player can click
   * `facing` - the direction the player must be facing
   * `facing3D` - boolean, facing is 3D (true) or 2D (false)
   * `half` - `top` or `bottom`, the half that must be clicked

 ### GoalLookAtBlock(pos, world, options = {})
 Path into a position were a blockface of block at pos is visible. Fourth argument is optional and contains extra options.
  * `pos` - Vec3 the block position to look at
  * `world` - the world of the bot (Can be accessed with `bot.world`)
  * `options` - object containing all optionals properties:
    * `reach` - number maximum distance from the clicked face. Default `4.5`
    * `entityHeight` - number Default is `1.6`

 ### GoalBreakBlock(x, y, z, bot, options)
 Deprecated. Wrapper for GoalLookAtBlock. Use GoalLookAtBlock instead.

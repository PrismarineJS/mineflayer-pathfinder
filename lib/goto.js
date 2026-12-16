// How far the bot must move (or how much the goal heuristic must improve) before it counts as progress.
// A small threshold keeps physics noise from defeating the watchdog while slow movement still accumulates.
// Any movement of this size counts, so in-place oscillation can keep the watchdog alive; callers that need a
// hard upper bound should also set timeout.
const PROGRESS_EPSILON = 0.1

function error (name, message) {
  const err = new Error(message)
  err.name = name
  return err
}

function parseTimeout (value, name) {
  if (value == null) return null
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new TypeError(`goto option "${name}" must be a non-negative finite number`)
  }
  return value
}

/**
 * Adds a easy-to-use API wrapper for quickly executing a goal, optionally guarded by a total
 * timeout and/or a no-progress watchdog.
 *
 * Progress is measured from what the bot actually does rather than from pathfinder replans: moving
 * at least PROGRESS_EPSILON blocks from the last progress position (which also lets detours count),
 * improving the goal's own heuristic by at least PROGRESS_EPSILON, or actively mining/building. The
 * search slices while the first path is being computed also count as progress.
 *
 * @param {Bot} bot - The bot.
 * @param {Goal} goal - The goal to execute.
 * @param {object} [options] - Optional watchdog options.
 * @param {number} [options.timeout] - Reject with Timeout if the goal is not reached within this many ms.
 * @param {number} [options.stallTimeout] - Reject with StallTimeout after this many ms without progress.
 * @returns {Promise} - resolves on success, rejects on error
 */
function goto (bot, goal, options) {
  return new Promise((resolve, reject) => {
    const opts = options ?? {}
    const timeout = parseTimeout(opts.timeout, 'timeout')
    const stallTimeout = parseTimeout(opts.stallTimeout, 'stallTimeout')

    let settled = false
    let totalTimer = null
    let stallTimer = null
    let progressPosition = null
    let bestHeuristic = Infinity
    let searching = true

    function goalHeuristic (position) {
      if (!position || !goal || typeof goal.heuristic !== 'function') return null
      const node = typeof position.floored === 'function'
        ? position.floored()
        : { x: Math.floor(position.x), y: Math.floor(position.y), z: Math.floor(position.z) }
      const value = goal.heuristic(node)
      return Number.isFinite(value) ? value : null
    }

    function isWorking () {
      const pathfinder = bot.pathfinder
      return (typeof pathfinder.isMining === 'function' && pathfinder.isMining()) ||
        (typeof pathfinder.isBuilding === 'function' && pathfinder.isBuilding())
    }

    function checkProgress () {
      const position = bot.entity && bot.entity.position
      let progressed = isWorking()

      if (position) {
        if (progressPosition === null) {
          progressPosition = { x: position.x, y: position.y, z: position.z }
        }

        const heuristic = goalHeuristic(position)
        if (heuristic !== null && heuristic < bestHeuristic - PROGRESS_EPSILON) {
          bestHeuristic = heuristic
          progressed = true
        }

        const dx = position.x - progressPosition.x
        const dy = position.y - progressPosition.y
        const dz = position.z - progressPosition.z
        if (dx * dx + dy * dy + dz * dz >= PROGRESS_EPSILON * PROGRESS_EPSILON) {
          progressed = true
        }

        if (progressed) {
          progressPosition = { x: position.x, y: position.y, z: position.z }
          if (heuristic !== null && heuristic < bestHeuristic) bestHeuristic = heuristic
        }
      }

      return progressed
    }

    function armStallTimer () {
      if (stallTimer !== null) clearTimeout(stallTimer)
      stallTimer = setTimeout(onStallTimeout, stallTimeout)
    }

    function noteProgress () {
      if (stallTimeout !== null) armStallTimer()
    }

    function onPhysicsTick () {
      if (settled) return
      if (checkProgress()) armStallTimer()
    }

    function onStallTimeout () {
      stallTimer = null
      if (settled) return
      if (checkProgress()) {
        armStallTimer()
        return
      }

      cleanup(error('StallTimeout', `No progress was made toward the goal for ${stallTimeout} ms!`), true)
    }

    function goalReached () {
      cleanup()
    }

    function noPathListener (results) {
      if (results.status === 'partial') {
        // Slices of the initial search are progress. Once a path exists the pathfinder emits more
        // path updates when it replans around a stuck bot, which must not hide a stall.
        if (searching) noteProgress()
        return
      }

      if (results.status === 'success' && searching) {
        searching = false
        noteProgress()
      }

      // A search that fails or is still slicing reconstructs its best node, which is the start node
      // and so an empty path. Only a 'success' with nothing to walk means the goal is already met.
      if (results.status === 'noPath') {
        cleanup(error('NoPath', 'No path to the goal!'))
      } else if (results.status === 'timeout') {
        cleanup(error('Timeout', 'Took to long to decide path to goal!'))
      } else if (results.status === 'success' && results.path.length === 0) {
        cleanup()
      }
    }

    function goalChangedListener (newGoal) {
      if (newGoal !== goal) {
        cleanup(error('GoalChanged', 'The goal was changed before it could be completed!'))
      }
    }

    function pathStopped () {
      cleanup(error('PathStopped', 'Path was stopped before it could be completed! Thus, the desired goal was not reached.'))
    }

    function cleanup (err, stopPathing = false) {
      if (settled) return
      settled = true

      if (totalTimer !== null) {
        clearTimeout(totalTimer)
        totalTimer = null
      }
      if (stallTimer !== null) {
        clearTimeout(stallTimer)
        stallTimer = null
      }

      bot.removeListener('goal_reached', goalReached)
      bot.removeListener('path_update', noPathListener)
      bot.removeListener('goal_updated', goalChangedListener)
      bot.removeListener('path_stop', pathStopped)
      bot.removeListener('physicsTick', onPhysicsTick)

      // Run callback on next event stack to let pathfinder properly cleanup,
      // otherwise chaining waypoints does not work properly.
      setTimeout(() => {
        if (err) {
          reject(err)
        } else {
          resolve()
        }
      }, 0)

      if (stopPathing) {
        // Listeners are removed above, so the events stop()/setGoal(null) emit cannot reject this
        // promise with PathStopped/GoalChanged instead of the watchdog error.
        bot.pathfinder.stop()
        // stop() only takes effect when the next path node is reached; clearing the goal also stops
        // a bot that is stuck before reaching it.
        bot.pathfinder.setGoal(null)
      }
    }

    bot.on('path_stop', pathStopped)
    bot.on('goal_reached', goalReached)
    bot.on('path_update', noPathListener)
    bot.on('goal_updated', goalChangedListener)

    if (stallTimeout !== null) {
      const position = bot.entity && bot.entity.position
      if (position) {
        progressPosition = { x: position.x, y: position.y, z: position.z }
        const heuristic = goalHeuristic(position)
        bestHeuristic = heuristic === null ? Infinity : heuristic
      }
      bot.on('physicsTick', onPhysicsTick)
    }

    if (timeout !== null) {
      totalTimer = setTimeout(() => {
        totalTimer = null
        cleanup(error('Timeout', `Timed out after ${timeout} ms before the goal was reached!`), true)
      }, timeout)
    }

    if (stallTimeout !== null) armStallTimer()

    try {
      bot.pathfinder.setGoal(goal)
    } catch (err) {
      cleanup(err)
    }
  })
}

module.exports = goto

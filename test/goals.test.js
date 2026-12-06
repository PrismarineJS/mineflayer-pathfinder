/* eslint-env mocha */

const assert = require('assert')
const { Vec3 } = require('vec3')
const { GoalCompositeAll, GoalCompositeAny, GoalInvert, GoalLookAtBlock, Goal } = require('../lib/goals.js')

class ConstGoal extends Goal {
  constructor (h, end = false) {
    super()
    this.h = h
    this.end = end
  }

  heuristic () { return this.h }
  isEnd () { return this.end }
}

describe('GoalCompositeAll.heuristic', function () {
  it('returns exactly 0 when every sub-goal heuristic is already 0', function () {
    const goal = new GoalCompositeAll([new ConstGoal(0), new ConstGoal(0)])
    assert.strictEqual(goal.heuristic({}), 0)
  })

  it('returns the true max, including a negative value from a nested GoalInvert', function () {
    // GoalInvert.heuristic() negates its wrapped goal's heuristic, so it's a
    // real, legitimate source of negative sub-goal heuristics.
    const goal = new GoalCompositeAll([new GoalInvert(new ConstGoal(5)), new ConstGoal(3)])
    // sub-heuristics are -5 and 3; max is 3
    assert.strictEqual(goal.heuristic({}), 3)
  })

  it('returns the true (negative) max when every sub-goal heuristic is negative', function () {
    const goal = new GoalCompositeAll([new GoalInvert(new ConstGoal(5)), new GoalInvert(new ConstGoal(1))])
    // sub-heuristics are -5 and -1; max is -1, not 0
    assert.strictEqual(goal.heuristic({}), -1)
  })

  it('does not crash on an empty goal list', function () {
    const goal = new GoalCompositeAll([])
    assert.strictEqual(goal.heuristic({}), -Infinity)
  })
})

describe('GoalCompositeAny.heuristic (sanity check, unchanged)', function () {
  it('returns the true min across sub-goals', function () {
    const goal = new GoalCompositeAny([new ConstGoal(7), new ConstGoal(2)])
    assert.strictEqual(goal.heuristic({}), 2)
  })
})

describe('GoalLookAtBlock.isEnd', function () {
  function mockWorld (targetPos) {
    return {
      raycast (startPos, direction, range) {
        // Intersect ray with the target block's AABB [targetPos, targetPos + 1]
        let tmin = 0
        let tmax = range
        for (const axis of ['x', 'y', 'z']) {
          const min = targetPos[axis]
          const max = targetPos[axis] + 1
          const d = direction[axis]
          if (Math.abs(d) < 1e-9) {
            if (startPos[axis] < min || startPos[axis] > max) return null
          } else {
            let t1 = (min - startPos[axis]) / d
            let t2 = (max - startPos[axis]) / d
            if (t1 > t2) [t1, t2] = [t2, t1]
            tmin = Math.max(tmin, t1)
            tmax = Math.min(tmax, t2)
            if (tmin > tmax) return null
          }
        }
        return { position: targetPos.clone() }
      }
    }
  }

  it('reaches a ceiling block overhead using the bot eye height rather than offsetting the target block', function () {
    const target = new Vec3(0, 64, 0)
    const goal = new GoalLookAtBlock(target, mockWorld(target), { reach: 4.5, entityHeight: 1.6 })
    // Standing at y=60 puts eyes at y=61.6, which is 2.4 blocks below the target bottom face (y=64.0).
    assert.strictEqual(goal.isEnd(new Vec3(0, 60, 0)), true)
    // Standing at y=57 puts eyes at y=58.6, which is 5.4 blocks below the bottom face (> 4.5 reach).
    assert.strictEqual(goal.isEnd(new Vec3(0, 57, 0)), false)
  })

  it('recognizes the +X and +Z faces when standing adjacent to a head-level block', function () {
    const target = new Vec3(0, 65, 0)
    const goal = new GoalLookAtBlock(target, mockWorld(target), { reach: 4.5, entityHeight: 1.6 })
    assert.strictEqual(goal.isEnd(new Vec3(1, 64, 0)), true)
    assert.strictEqual(goal.isEnd(new Vec3(0, 64, 1)), true)
    assert.strictEqual(goal.isEnd(new Vec3(-1, 64, 0)), true)
    assert.strictEqual(goal.isEnd(new Vec3(0, 64, -1)), true)
  })
})

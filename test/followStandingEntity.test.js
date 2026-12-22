/* eslint-env mocha */
// A bot following an entity stands once it is within range of it. The goal keeps the cell the entity was in, and notes
// a new one only when the entity has gone further than the range from it. So an entity that moved less than that, away
// from the bot, stood out of its range for good, and the bot stood too: a bot fighting a cow that its first hit knocked
// back two blocks stayed four blocks from it, out of reach.
const assert = require('assert')
const { Vec3 } = require('vec3')
const { goals } = require('mineflayer-pathfinder')

describe('GoalFollow and an entity that moved a little and stands', () => {
  const at = (x, z) => new Vec3(x + 0.5, 1, z + 0.5)

  it('knows when the bot at its end is out of range of where the entity is now', () => {
    const entity = { position: at(8, 3) }
    const goal = new goals.GoalFollow(entity, 2)
    const bot = at(8, 5).floored()
    assert.ok(goal.isEnd(bot))
    assert.strictEqual(goal.hasLeft(bot), false, 'it is where it was')

    entity.position = at(8, 1)
    assert.strictEqual(goal.hasChanged(), false, 'two blocks: not far enough to plan again on the way')
    assert.strictEqual(goal.hasLeft(bot), true, 'but the bot that has arrived is four from it')
    assert.ok(!goal.isEnd(bot), 'and the goal is where it is now')
    assert.ok(goal.isEnd(at(8, 3).floored()))
    assert.strictEqual(goal.hasLeft(at(8, 3).floored()), false, 'once there, it stands')
  })

  it('leaves the bot standing while the entity moves about within its range', () => {
    const entity = { position: at(8, 3) }
    const goal = new goals.GoalFollow(entity, 2)
    entity.position = at(9, 4)
    assert.strictEqual(goal.hasLeft(at(8, 5).floored()), false)
  })
})

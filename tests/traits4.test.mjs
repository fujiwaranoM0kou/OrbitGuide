import assert from 'node:assert/strict'
import { test } from 'node:test'
import { emptyCycle, emptySource, runCycle, orders, dpsAt, slots } from '../src/cycleEngine.ts'
import { cycleBoost, emptyMods } from '../src/labEngine.ts'
const [a, b, c] = slots
function check(rows, opts = {}, mode = 'pve', boost) {
  const sources = Object.fromEntries(
    [a, b, c].map((slot) => [
      slot,
      { ...emptySource(), observed: 100, crit: 120, magazine: 10, rpm: 60, ...opts[slot] },
    ]),
  )
  const r = runCycle(
    {
      ...emptyCycle(),
      order: rows.map(([slot, count = 1]) => ({ slot, count })),
      sources,
      repeat: false,
      span: 25,
    },
    mode,
    boost,
  )
  assert.equal(r.reason, '')
  return r
}
test('firing line applies exclusively to precision in range, never PvP', () => {
  const x = { [a]: { trait: 'line', hits: '12', team: true } }
  assert.equal(check([[a, 2]], x).total, 244)
  assert.equal(check([[a, 2]], x, 'pvp').total, 220)
  x[a].team = false
  assert.equal(check([[a, 2]], x).total, 220)
})
test('vorpal needs explicit target and ammo; manual weapon perk is replaced', () => {
  const p = { mods: emptyMods() }
  p.mods[3][0] = 15
  const x = { [a]: { trait: 'vorpal', shared: true, ammo: 'special', boss: true } }
  assert.ok(Math.abs(check([[a]], x, 'pve', cycleBoost(p)).total - 115) < 1e-6)
  x[a].boss = false
  assert.equal(check([[a]], x).total, 100)
})
test('bait and switch needs three landed weapons, refreshes only after expiry', () => {
  const x = { [c]: { trait: 'bait' } }
  assert.equal(check([[a], [b], [c, 2]], x).total, 430)
  // A continuous chain can take longer than seven seconds in total.
  assert.equal(check([[a, 5], [b, 5], [c, 2]], x).total, 1230)
  assert.equal(check([[a], [b], [c, 2]], { ...x, [b]: { hits: '0' } }).total, 300)
  assert.equal(check([[a], [b], [c, 2]], { ...x, [b]: { delay: 8 } }).total, 400)
})
test('focused fury uses base magazine and resets on stow', () => {
  const x = { [a]: { trait: 'fury', hits: '2', baseMagazine: 10 } }
  assert.equal(check([[a, 5]], x).total, 630)
  assert.equal(check([[a, 3], [b], [a, 2]], x).total, 700)
  assert.equal(check([[a, 3], [b], [a, 2]], { ...x, [b]: { impact: 6 } }).total, 700)
})
test('permutations deduplicate repeated actions, burst excludes the boundary', () => {
  assert.equal(orders([a, b, a, c].map((slot) => ({ slot, count: 1 }))).length, 12)
  assert.equal(
    orders([a, b, c, a, b, c].map((slot, count) => ({ slot, count: count + 1 }))).length <= 120,
    true,
  )
  assert.equal(dpsAt(check([[a, 6]]), 5), 100)
})

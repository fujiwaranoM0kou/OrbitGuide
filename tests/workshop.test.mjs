import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
import {
  changeMod,
  continuous,
  effects,
  emptyMods,
  panel,
  roundedDamage,
  simulate,
  perkPresets,
} from '../src/labEngine.ts'

function draft(bonuses = {}, simulation = {}) {
  const p = { base: 100, mods: emptyMods(), simulation: { rpm: 60, magazine: 4, span: 4, ...simulation } }
  for (const [id, value] of Object.entries(bonuses)) {
    const e = effects.find((x) => x.id === id)
    p.mods = changeMod(p, e, value)
  }
  return p
}
const close = (actual, value) => assert.ok(Math.abs(actual - value) < 1e-8, String(actual))

test('decimal multipliers round at the presentation boundary, not on each shot', () => {
  const p = draft(
    { radiant: 20, well: 25, weaken: 15, surge3: 22 },
    {
      magazine: 2,
      reserve: 1,
      reload: 1.5,
      span: 5,
      timing: { well: { ...continuous, duration: 1 } },
    },
  )
  p.base = 10000
  const report = simulate(p)
  close(report.total, 51209.5)
  assert.equal(roundedDamage(report.total), 51210)
  assert.equal(roundedDamage(51209.499999), 51209)
  assert.equal(roundedDamage(report.dps), 10242)
})

test('legacy plan keeps four-group modifiers and 17,538 smoke result', () => {
  const old = {
    base: 10_000,
    mods: [
      [20, 25, 0],
      [15, 0, 0],
      [0, 0, 22, 0, 0],
      [0, 0],
    ],
  }
  const report = simulate(old)
  assert.equal(report.hit, 17538)
  assert.deepEqual(
    report.covered.map((e) => e.id),
    ['radiant'],
  )
  old.mods[3] = [15, 20]
  close(simulate(old).mult, 1.25 * 1.15 * 1.22 * 1.15 * 1.2)
})

test('independent effects multiply, tied activity and weapon surges count once per group', () => {
  const p = draft({
    surge2: 17,
    surge4: 25,
    perk: 30,
    intrinsic: 10,
    activitySurge: 25,
    overcharge: 25,
    other: 8,
  })
  const report = simulate(p)
  close(report.mult, 1.25 * 1.3 * 1.1 * 1.25 * 1.08)
  assert.equal(report.counts.overcharge.hidden, 4)
  assert.equal(report.counts.surge2.hidden, 4)
})

test('buff takeover, expiry and recurring windows include the start and exclude the end', () => {
  const p = draft(
    { radiant: 20, well: 25, tractor: 30, weaken: 15 },
    {
      timing: {
        well: { ...continuous, start: 1, duration: 1, repeat: 2 },
        tractor: { ...continuous, start: 2, duration: 1 },
      },
    },
  )
  const result = simulate(p)
  ;[138, 143.75, 156, 143.75].forEach((v, i) => close(result.shots[i].damage, v))
  assert.deepEqual(result.counts.radiant, { used: 2, hidden: 2 })
  close(result.total, 581.5)
  close(result.dps, 145.375)
})

test('partial reserve and measured reload gap, depletion does not shorten DPS denominator', () => {
  const p = draft({}, { magazine: 3, reserve: 2, span: 10, reload: 2.5, delay: 1 })
  const r = simulate(p)
  assert.deepEqual(
    r.shots.map((s) => s.time),
    [1, 2, 3, 5.5, 6.5],
  )
  assert.equal(r.dry, true)
  assert.equal(r.reloads, 1)
  assert.equal(r.dps, 50)
  assert.equal(r.remaining, 0)
  assert.equal(simulate(p, 5.5).shots.length, 3)
  assert.equal(simulate(p, 5.5).remaining, 2)
})

test('cyclic fire respects RPM including an instant refill, no phantom shot on the boundary', () => {
  const p = draft({}, { magazine: 1, infinite: true, rpm: 180, span: 10, reload: 0 })
  const r = simulate(p)
  assert.equal(r.shots.length, 30)
  assert.equal(r.remaining, Infinity)
  assert.equal(r.reloads, 29)
  p.simulation.reload = null
  assert.match(simulate(p).reason, /未填换弹/)
})

test('after-shot and reload procs include timing but exclude the triggering shot', () => {
  const p = draft(
    { perk: 30, other: 10 },
    {
      magazine: 2,
      reserve: 2,
      reload: 1,
      timing: {
        perk: { ...continuous, trigger: 'afterShot', after: 1, duration: 2 },
        other: { ...continuous, trigger: 'reload', duration: 0.5 },
      },
    },
  )
  assert.deepEqual(
    simulate(p).shots.map((s) => Math.round(s.damage)),
    [100, 130, 110, 100],
  )
  const kc = draft(
    { perk: 25 },
    {
      magazine: 1,
      reserve: 1,
      reload: 3.6,
      timing: {
        perk: { ...continuous, trigger: 'killReload', duration: 5 },
      },
    },
  )
  assert.equal(simulate(kc).total, 225)
  kc.simulation.reload = 3.61
  assert.equal(simulate(kc).total, 200)
})

test('accuracy applies after precision mix, ammo is consumed even when missing', () => {
  const p = draft({ perk: 25 }, { accuracy: 80, precision: 50, critBase: 200, hp: 450 })
  const r = simulate(p)
  assert.equal(r.hit, 125)
  assert.equal(r.unbuffed, 480)
  assert.equal(r.total, 600)
  assert.equal(r.killTime, 2)
  p.simulation.accuracy = 0
  assert.equal(simulate(p).total, 0)
  assert.equal(simulate(p).remaining, 0)
  assert.equal(simulate(p).killTime, undefined)
})

test('missing precision input, late starts and unreasonably large input', () => {
  assert.match(simulate(draft({}, { rpm: 1e-310, infinite: true, reload: 1 })).reason, /射速/)
  assert.equal(simulate(draft({ weaken: 15 }, { hp: 115 })).killTime, 0)
  assert.match(simulate(draft({}, { precision: 60 })).reason, /精确/)
  assert.match(simulate(draft({}, { delay: 4 })).reason, /首发/)
  assert.equal(simulate(draft({}, { rpm: 1e6, span: 1e6, infinite: true, reload: 0 })).shots.length, 15000)
})

test('panel uses literal RPM and magazine, does not infer seconds from reload stat or charge times', async () => {
  const atlas = JSON.parse(await readFile(new URL('../src/data/atlas.json', import.meta.url), 'utf8'))
  for (const perk of perkPresets) {
    const source = atlas.find((i) => i.id === 'a-' + perk.hash)
    assert.equal(source.title, perk.name.split(' · ')[0])
  }
  assert.deepEqual(panel(atlas.find((i) => i.title === '命运终结者')), { rpm: 140, magazine: 10 })
  assert.deepEqual(
    panel({ details: [{ label: '基础面板', value: '充能时间 533 · 填装速度 30 · 弹匣 5' }] }),
    { rpm: 0, magazine: 5 },
  )
})

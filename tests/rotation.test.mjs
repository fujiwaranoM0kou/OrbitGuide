import assert from 'node:assert/strict'
import { test } from 'node:test'
import { emptyCycle, emptySource, runCycle, sourceBase } from '../src/cycleEngine.ts'
import { emptyMods, cycleBoost, continuous } from '../src/labEngine.ts'
const gun = '动能武器',
  second = '能量武器',
  heavy = '威能武器',
  grenade = '手雷'
function spec(sources, order, opts = {}) {
  return {
    ...emptyCycle(),
    span: 5,
    ...opts,
    sources: Object.fromEntries(
      Object.entries(sources).map(([slot, s]) => [
        slot,
        { ...emptySource(), observed: 100, rpm: 60, magazine: 1, ...s },
      ]),
    ),
    order: order.map(([slot, count = 1]) => ({ slot, count })),
  }
}
test('player observations calibrate body damage; target and PvP resistance are isolated', () => {
  const c = spec(
    { [gun]: { observed: 520, factor: 1.3, samples: 4, hits: '212', crit: 140, magazine: 3, shared: true } },
    [[gun]],
    { hp: 180, shield: 70, reduction: 20 },
  )
  assert.equal(sourceBase(c.sources[gun]), 100)
  let pve = runCycle(c, 'pve', () => ({ factor: 2, effects: ['x'] }))
  assert.equal(pve.total, 760)
  assert.equal(pve.killTime, 0)
  let pvp = runCycle(c, 'pvp', () => {
    throw Error('leaked PvE')
  })
  assert.deepEqual(
    pvp.traces.map((e) => e.value),
    [112, 80, 112],
  )
  assert.equal(pvp.target, 250)
  assert.equal(pvp.killTime, 2)
})
test('three weapons maintain their own magazines and fire clocks, including time spent swapping', () => {
  const c = spec(
    { [gun]: { magazine: 2, delay: 0.2 }, [second]: { delay: 0.3, magazine: 2 }, [heavy]: { delay: 0.1 } },
    [[gun], [second], [heavy]],
  )
  const r = runCycle(c, 'pve')
  assert.deepEqual(
    r.traces.map((e) => e.time),
    [0.2, 0.5, 0.6, 1.2, 1.5],
  )
  assert.equal(r.total, 500)
})
test('stow refill consumes finite reserve only after the measured timeout', () => {
  const c = spec({ [gun]: { reserve: 1, auto: 1.5 }, [heavy]: { delay: 0.5, magazine: 2 } }, [
    [gun],
    [heavy, 2],
  ])
  const r = runCycle(c, 'pve')
  assert.equal(r.reason, '')
  assert.deepEqual(
    r.traces.map((e) => [e.kind, e.time]),
    [
      ['命中', 0],
      ['命中', 0.5],
      ['命中', 1.5],
      ['自动装填', 1.5],
      ['命中', 1.5],
    ],
  )
  assert.equal(r.tracks.get(gun).reserve, 0)
  c.sources[gun].auto = 1.51
  assert.match(runCycle(c, 'pve').reason, /末发/)
})
test('continuous precision chain, cap and miss reset', () => {
  const c = spec({ [gun]: { threshold: 2, refund: 1, hits: '22022', crit: 150, magazine: 4, rpm: 120 } }, [
    [gun, 10],
  ])
  const r = runCycle(c, 'pve')
  assert.equal(r.tracks.get(gun).refunded, 2)
  assert.equal(r.tracks.get(gun).shots, 6)
  assert.deepEqual(
    r.traces.filter((e) => e.kind === '返还').map((e) => e.time),
    [0.5, 2],
  )
  assert.equal(r.total, 750)
})
test('burst groups, partial final magazine, reload and timing triggers', () => {
  const plan = {
    mods: emptyMods(),
    simulation: {
      timing: {
        well: { ...continuous, trigger: 'reload', duration: 1 },
        weaken: { ...continuous, trigger: 'afterShot', after: 2, duration: 1.4 },
      },
    },
  }
  plan.mods[0][1] = 25
  plan.mods[1][0] = 15
  const c = spec(
    { [gun]: { rpm: 120, magazine: 4, burst: 2, pause: 1.1, reserve: 1, reload: 1.2, shared: true } },
    [[gun, 10]],
  )
  const r = runCycle(c, 'pve', cycleBoost(plan))
  assert.deepEqual(
    r.traces.map((e) => e.time),
    [0, 0.5, 1.6, 2.1, 3.3, 3.3],
  )
  assert.deepEqual(
    r.traces.map((e) => e.factor),
    [1, 1, 1.15, 1, 1, 1.25],
  )
  assert.equal(r.total, 540)
})
test('serial skill charges refill without counting cooldown as extra casts', () => {
  const c = spec({ [grenade]: { charges: 2, cooldown: 2, recovery: 0.25 } }, [[grenade]])
  const r = runCycle(c, 'pve')
  assert.deepEqual(
    r.traces.map((e) => e.time),
    [0, 0.25, 2, 4],
  )
  c.sources[grenade].cooldown = 0
  assert.equal(runCycle(c, 'pve').total, 200)
})
test('skills skip while charging, impacts remain in flight across actions; end excluded', () => {
  const c = spec(
    {
      [grenade]: {
        observed: 0,
        cooldown: 2,
        recovery: 0.2,
        impact: 0.5,
        blast: 200,
        fuse: 0.5,
        dot: 20,
        period: 0.5,
        ticks: 2,
      },
      [gun]: { magazine: 2 },
    },
    [[grenade], [gun]],
    { span: 3 },
  )
  const r = runCycle(c, 'pve')
  assert.equal(r.total, 440)
  assert.deepEqual(
    r.traces.map((e) => e.time),
    [0.2, 0.5, 1, 1, 1.2, 1.5, 2.5],
  )
})
test('refresh cancels ticks on the next landing, but a miss does not cancel', () => {
  const c = spec({ [gun]: { magazine: 3, dot: 5, ticks: 3, period: 1, hits: '101' } }, [[gun]])
  const r = runCycle(c, 'pve')
  assert.deepEqual(
    r.traces.filter((e) => e.kind === '持续').map((e) => e.time),
    [1, 3, 4],
  )
  c.sources[gun].refresh = false
  assert.equal(runCycle(c, 'pve').total, 225)
})
test('one-pass action, partial span and missing prerequisites', () => {
  const c = spec({ [gun]: { magazine: 5 } }, [[gun, 3]], { repeat: false })
  assert.equal(runCycle(c, 'pve').total, 300)
  assert.equal(runCycle(c, 'pve', undefined, 2).total, 200)
  c.sources[gun].hits = '2'
  assert.match(runCycle(c, 'pve').reason, /精准/)
  c.sources[gun].hits = ''
  c.sources[gun].threshold = 3
  assert.match(runCycle(c, 'pve').reason, /返还/)
})
test('zero-time loops and large traces are bounded', () => {
  const c = spec({ [grenade]: { cooldown: 1e-12 } }, [[grenade]])
  assert.match(runCycle(c, 'pve').reason, /过多/)
})
test('fractional cadence never adds a shot at the exact cutoff', () => {
  for (const rpm of [450, 600, 720, 900, 1200]) {
    const c = spec({ [gun]: { rpm, magazine: 1000 } }, [[gun]], { span: 2 })
    assert.equal(runCycle(c, 'pve').tracks.get(gun).shots, rpm / 30)
  }
})
test('auto-load is reflected in final ammo even when the weapon is never drawn again', () => {
  const c = spec({ [gun]: { auto: 1, reserve: 3 }, [grenade]: { delay: 0.25 } }, [[gun], [grenade]], {
    repeat: false,
  })
  const r = runCycle(c, 'pve')
  assert.equal(r.traces.at(-1).time, 1)
  assert.equal(r.traces.at(-1).kind, '自动装填')
  assert.equal(r.tracks.get(gun).remaining, 1)
  assert.equal(r.tracks.get(gun).reserve, 2)
  assert.equal(runCycle(c, 'pve', undefined, 1).tracks.get(gun).auto, 0)
})
test('ammo taken from reserve cannot be created; precision gaps interrupt streaks', () => {
  const c = spec(
    { [gun]: { magazine: 2, reserve: 1, useReserve: true, threshold: 2, refund: 2, hits: '2', crit: 120 } },
    [[gun]],
  )
  assert.equal(runCycle(c, 'pve').total, 360)
  c.sources[gun].precisionGap = 0.9
  c.sources[gun].reserve = 0
  assert.equal(runCycle(c, 'pve').total, 240)
})
test('timed PvE boosts expire without affecting an in-flight projectile or another weapon', () => {
  const plan = { mods: emptyMods(), simulation: { timing: { well: { ...continuous, duration: 1 } } } }
  plan.mods[0][1] = 25
  const c = spec({ [gun]: { impact: 1.2, blast: 400, fuse: 0.75, shared: true }, [heavy]: { delay: 0.55 } }, [
    [gun],
    [heavy],
  ])
  const r = runCycle(c, 'pve', cycleBoost(plan))
  assert.deepEqual(
    r.traces.map((e) => e.value),
    [100, 125, 500],
  )
})
test('repeated slot shares ammo and reloads; measured delays rather than animation estimates', () => {
  const c = spec(
    { [gun]: { delay: 0.4, magazine: 2, reserve: 1, reload: 1.3 }, [heavy]: { delay: 0.6 } },
    [[gun, 2], [heavy], [gun]],
    { repeat: false },
  )
  const r = runCycle(c, 'pve')
  assert.deepEqual(
    r.traces.map((e) => e.time),
    [0.4, 1.4, 2, 3.7, 3.7],
  )
  assert.equal(r.tracks.get(gun).reloads, 1)
})
test('two support skills can supply separate lanes, overriding only weaker active effects', () => {
  const plan = { mods: emptyMods() }
  plan.mods[0][0] = 20
  plan.mods[1][0] = 15
  const c = spec(
    {
      [grenade]: { observed: 0, skillBuff: 30, buffTime: 2, weaken: true, impact: 0.4 },
      ['职业技能']: { observed: 0, skillBuff: 25, buffTime: 1 },
      [gun]: { magazine: 4, shared: true },
    },
    [[grenade], ['职业技能'], [gun]],
  )
  const r = runCycle(c, 'pve', cycleBoost(plan))
  assert.equal(r.reason, '')
  const shots = r.traces.filter((e) => e.slot === gun)
  assert.deepEqual(
    shots.map((e) => Math.round(100 * e.value)),
    [14375, 15600, 15600, 13800],
  )
  assert.deepEqual(shots[1].effects, ['焕光', '手雷减益 +30%'])
  assert.deepEqual(shots[3].effects, ['焕光', '削弱'])
  c.sources[gun].shared = false
  assert.deepEqual(
    runCycle(c, 'pve')
      .traces.filter((e) => e.slot === gun)
      .map((e) => Math.round(e.value)),
    [125, 130, 130, 100],
  )
})
test('skills never leak PvE damage increases into PvP', () => {
  const c = spec({ [grenade]: { skillBuff: 500, buffTime: 3 }, [gun]: { magazine: 2 } }, [[grenade], [gun]])
  assert.equal(runCycle(c, 'pvp').total, 300)
})

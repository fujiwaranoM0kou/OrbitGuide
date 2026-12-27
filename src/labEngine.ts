import type { Item, Plan } from './core'
import type { Boost, Loadout } from './cycleEngine'

// Keep the original four rows in Plan.mods readable by older installations.
// A rule's row and column are storage addresses, independent of display order.
export type Trigger = 'clock' | 'afterShot' | 'reload' | 'killReload'
export type Timing = {
  trigger: Trigger
  start: number
  duration: number
  repeat: number
  after: number
}
export type Rotation = {
  weapon: string
  rpm: number
  magazine: number
  reserve: number
  infinite: boolean
  reload: number | null
  span: number
  delay: number
  accuracy: number
  precision: number
  critBase: number
  hp: number
  timing: Record<string, Timing>
  perkId?: number
}
export type LabPlan = Plan & { simulation?: Rotation; goals?: number[]; cycles?: Loadout }
export const defaultRotation: Rotation = {
  weapon: '',
  rpm: 0,
  magazine: 0,
  reserve: 0,
  infinite: false,
  reload: null,
  span: 15,
  delay: 0,
  accuracy: 100,
  precision: 0,
  critBase: 0,
  hp: 0,
  timing: {},
}
export const continuous: Timing = { trigger: 'clock', start: 0, duration: 0, repeat: 0, after: 1 }

export type Effect = {
  id: string
  row: number
  col: number
  name: string
  pct?: number
  seconds?: number
}
type Group = { title: string; hint: string; independent?: boolean; effects: Effect[] }
export const groups: Group[] = [
  {
    title: '全局武器增益',
    hint: '同一发只计最高值。强增益结束后，仍在生效的弱增益可接替。',
    effects: [
      { id: 'radiant', row: 0, col: 0, name: '焕光', pct: 20 },
      { id: 'well', row: 0, col: 1, name: '光焰之井', pct: 25 },
      { id: 'rift', row: 0, col: 3, name: '强能裂痕', pct: 20, seconds: 15 },
      { id: 'empower', row: 0, col: 2, name: '自定' },
    ],
  },
  {
    title: '目标减益',
    hint: '只算已施加到同一目标上的减益。不同削弱不会相乘。',
    effects: [
      { id: 'weaken', row: 1, col: 0, name: '削弱', pct: 15, seconds: 6 },
      { id: 'tractor', row: 1, col: 1, name: '牵引器火炮', pct: 30, seconds: 10 },
      { id: 'deadfall', row: 1, col: 3, name: '狩猎陷阱', pct: 35 },
      { id: 'debuff', row: 1, col: 2, name: '自定' },
    ],
  },
  {
    title: '武器激涌',
    hint: '按武器伤害类型匹配。四层需要对应异域或神器效果。',
    effects: [
      { id: 'surge1', row: 2, col: 0, name: '一层', pct: 10 },
      { id: 'surge2', row: 2, col: 1, name: '二层', pct: 17 },
      { id: 'surge3', row: 2, col: 2, name: '三层', pct: 22 },
      { id: 'surge4', row: 2, col: 3, name: '四层', pct: 25 },
      { id: 'surge', row: 2, col: 4, name: '自定' },
    ],
  },
  {
    title: '独立乘区',
    hint: '仅录入可独立相乘的武器效果。不要重复填入已计入基础值的伤害。',
    independent: true,
    effects: [
      { id: 'perk', row: 3, col: 0, name: '武器特性' },
      { id: 'intrinsic', row: 3, col: 2, name: '异域固有' },
      { id: 'other', row: 3, col: 3, name: '其他独立修正' },
    ],
  },
  {
    title: '活动修正',
    hint: '仅在活动明确启用时选择。活动激涌和过载互斥，独立于上方武器激涌。',
    effects: [
      { id: 'activitySurge', row: 4, col: 0, name: '活动激涌', pct: 25 },
      { id: 'overcharge', row: 4, col: 1, name: '过载', pct: 25 },
      { id: 'activity', row: 3, col: 1, name: '自定' },
    ],
  },
]

export const perkPresets = [
  { hash: 3078487919, name: '诱导推销', pct: 30, trigger: 'afterShot', duration: 10 },
  { hash: 3744057135, name: '诱导推销 · 强化', pct: 30, trigger: 'afterShot', duration: 11 },
  { hash: 1015611457, name: '杀戮弹匣', pct: 25, trigger: 'killReload', duration: 5 },
  { hash: 2923251173, name: '杀戮弹匣 · 强化', pct: 25, trigger: 'killReload', duration: 5.5 },
] as const
export const effects = groups.flatMap((group) => group.effects)
export const labelOf = (e: Effect) =>
  e.name === '自定' ? groups.find((g) => g.effects.some((r) => r.id === e.id))!.title + '自定' : e.name
// A product of decimal percentages can land a few ULPs below an exact .5.
// Correct only the display boundary. Never round a hit before accumulating it.
export const roundedDamage = (n: number) => Math.round(n + Math.min(1e-8, Math.abs(n) * Number.EPSILON * 8))
export function emptyMods() {
  const rows: number[][] = []
  for (const e of effects) (rows[e.row] ??= [])[e.col] = 0
  return rows
}
export function changeMod(p: Plan, effect: Effect, value: number) {
  const rows = emptyMods()
  for (const e of effects) rows[e.row][e.col] = e.id === effect.id ? value : percent(p, e)
  return rows
}
export function percent(p: Plan, e: Effect) {
  return bounded(p.mods?.[e.row]?.[e.col], 0, 500)
}
function bounded(n: number | undefined, min: number, max: number, fallback = min) {
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n!)) : fallback
}
export function rotation(p: LabPlan): Rotation {
  const s = p.simulation || defaultRotation
  return {
    weapon: s.weapon || '',
    rpm: s.rpm >= 0.001 ? bounded(s.rpm, 0, 3000) : 0,
    magazine: Math.floor(bounded(s.magazine, 0, 1000)),
    reserve: Math.floor(bounded(s.reserve, 0, 100000)),
    infinite: !!s.infinite,
    reload: s.reload == null ? null : bounded(s.reload, 0, 300),
    span: bounded(s.span, 0.1, 300, 15),
    delay: bounded(s.delay, 0, 300),
    accuracy: bounded(s.accuracy, 0, 100, 100),
    precision: bounded(s.precision, 0, 100),
    critBase: bounded(s.critBase, 0, 1e9),
    hp: bounded(s.hp, 0, 1e12),
    timing: s.timing || {},
    perkId: s.perkId,
  }
}
export function panel(weapon: Item) {
  const values = weapon.details?.find((entry) => entry.label === '基础面板')?.value || ''
  return {
    rpm: Number(values.match(/射速 (\d+)/)?.[1] || 0),
    magazine: Number(values.match(/弹匣 (\d+)/)?.[1] || 0),
  }
}

type Rule = Effect & { value: number; group: number; timing: Timing }
export function enabled(p: LabPlan, sim = rotation(p)): Rule[] {
  const preset = perkPresets.find((pr) => pr.hash === sim.perkId)
  return groups.flatMap((g, group) =>
    g.effects.flatMap((e) => {
      const value = percent(p, e)
      if (!value) return []
      const name = e.id === 'perk' && preset ? preset.name : e.name
      return [{ ...e, name, value, group, timing: sim.timing[e.id] || continuous }]
    }),
  )
}
// Normalize comparisons at exact shot, activation, expiry and phase boundaries.
const seconds = (t: number) => Math.round(t * 1e9) / 1e9
function active(
  timing: Timing,
  time: number,
  index: number,
  shotTime: (n: number) => number,
  reloadGap: number,
  mag: number,
) {
  const { start, duration, repeat, trigger, after } = timing
  let since: number
  if (trigger === 'afterShot') {
    // The shot which procs an effect does not benefit from that effect.
    if (index < after) return false
    since = time - shotTime(after - 1)
  } else if (trigger === 'reload' || trigger === 'killReload') {
    if (index < mag || (trigger === 'killReload' && seconds(reloadGap) > 3.6)) return false
    since = time - shotTime(index - (index % mag))
  } else {
    since = seconds(time - start)
    if (since < 0) return false
    if (repeat >= 1e-9 && duration > 0) since -= Math.floor(seconds(since / repeat)) * repeat
  }
  return duration === 0 || seconds(since) < duration
}

function resolve(rules: Rule[], applies: (rule: Rule) => boolean) {
  const bonus = groups.map(() => 1)
  const winners: Rule[] = []
  const covered: Rule[] = []
  for (const r of rules) {
    if (!applies(r)) continue
    const factor = 1 + r.value / 100
    if (groups[r.group].independent) {
      bonus[r.group] *= factor
      winners.push(r)
      continue
    }
    if (factor <= bonus[r.group]) {
      covered.push(r)
      continue
    }
    const previous = winners.findIndex((e) => e.group === r.group)
    if (previous !== -1) covered.push(...winners.splice(previous, 1))
    bonus[r.group] = factor
    winners.push(r)
  }
  return { winners, covered, bonus, mult: bonus.reduce((n, x) => n * x, 1) }
}

export function simulate(p: LabPlan, phaseSeconds?: number) {
  const sim = rotation(p)
  const { magazine, rpm, reserve, infinite, accuracy, precision, delay, critBase } = sim
  const span = bounded(phaseSeconds, 0.1, 300, sim.span)
  const base = bounded(p.base, 0, 1e9)
  const rules = enabled(p, sim)
  const interval = rpm > 0 ? 60 / rpm : 0
  // Reload is measured from the last shot to the first shot of the next magazine.
  const gap = Math.max(interval, sim.reload ?? 0)
  const cycle = (magazine - 1) * interval + gap
  const shotTime = (i: number) =>
    seconds(delay + Math.floor(i / magazine) * cycle + (i % magazine) * interval)
  const state = (time: number, i: number) =>
    resolve(rules, (r) => active(r.timing, time, i, shotTime, gap, magazine || 1))
  const first = state(delay, 0)
  const hit = roundedDamage(base * first.mult)
  const expected = ((base + ((critBase - base) * precision) / 100) * accuracy) / 100
  const ammo = infinite ? Infinity : reserve + magazine
  const counts = Object.fromEntries(rules.map((r) => [r.id, { used: 0, hidden: 0 }]))
  const shots: {
    time: number
    damage: number
    total: number
    mult: number
    reload: boolean
    effective: string[]
  }[] = []
  let total = 0,
    carry = 0,
    reloads = 0,
    killTime: number | undefined
  let reason = ''
  if (!base) reason = '请先输入基础单发伤害。'
  else if (!rpm || !magazine) reason = '填写射速和弹匣容量后可模拟连续射击。'
  else if (precision && !critBase) reason = '请填写精确命中的基础伤害，或将精确占比设为 0。'
  else if (delay >= span) reason = '首发时间已超出输出窗口。'
  if (!reason) {
    const maxShots = Math.min(ammo, Math.ceil((span * rpm) / 60))
    for (let i = 0; i < maxShots; i++) {
      const time = shotTime(i)
      if (time >= span) break
      const reload = i > 0 && i % magazine === 0
      if (reload && sim.reload === null) {
        reason = '有备弹但未填换弹间隔，无法计算下一匣。'
        break
      }
      if (reload) reloads++
      const shot = i ? state(time, i) : first
      for (const r of shot.winners) counts[r.id].used++
      for (const r of shot.covered) counts[r.id].hidden++
      const damage = expected * shot.mult
      // Carry forward the lost fraction when summing long sequences of hits.
      const corrected = damage - carry
      const sum = total + corrected
      carry = sum - total - corrected
      total = sum
      if (sim.hp && killTime === undefined && total >= sim.hp * (1 - 8 * Number.EPSILON)) killTime = time
      shots.push({ time, damage, total, mult: shot.mult, reload, effective: shot.winners.map((r) => r.id) })
    }
  }
  return {
    ...first,
    hit,
    sim,
    span,
    rules,
    counts,
    shots,
    total,
    reloads,
    reason,
    killTime,
    dps: total / span,
    unbuffed: expected * shots.length,
    dry: shots.length === ammo && ammo > 0,
    remaining: ammo - shots.length,
    gap,
  }
}
export type Report = ReturnType<typeof simulate>

// Reuse stacking and clock windows, but feed the actual per-weapon history.
// The loadout step opts in to these groups. Skill damage and PvP never use them.
export function cycleBoost(plan: LabPlan): Boost {
  const rules = enabled(plan)
  return (time, index, at, reload, ownTrait) => {
    const { winners, mult } = resolve(rules, (rule) => {
      if (ownTrait && rule.id === 'perk') return false
      const t = rule.timing
      if (t.trigger === 'clock') return active(t, time, index, () => 0, 0, 1)
      if (t.trigger === 'killReload' && (!reload || reload.gap > 3.6)) return false
      const start = t.trigger === 'afterShot' ? at(t.after) : reload?.time
      return start != null && time >= start && (!t.duration || seconds(time - start) < t.duration)
    })
    return {
      factor: mult,
      effects: winners.map((r) => labelOf(r)),
      strongest: winners
        .filter((r) => r.group === 0 || r.group === 1)
        .map((r) => ({ group: r.group, value: r.value, name: labelOf(r) })),
    }
  }
}

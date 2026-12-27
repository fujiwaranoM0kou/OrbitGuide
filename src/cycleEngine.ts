// A timed rotation over a single target. Game data comes from the plan and the player's measurements.
export const slots = ['动能武器', '能量武器', '威能武器', '手雷', '近战', '职业技能', '超能'] as const
export type Slot = (typeof slots)[number]
export const isGun = (slot: Slot) => slots.indexOf(slot) < 3
export type Mode = 'pve' | 'pvp'
export type Loadout = {
  mode: Mode
  pve?: Cycle
  pvp?: Cycle
}
export type Cycle = {
  span: number
  hp: number
  shield: number
  reduction: number
  repeat: boolean
  order: { slot: Slot; count: number }[]
  sources: Partial<Record<Slot, Source>>
}
export type Trait = 'bait' | 'bait+' | 'fury' | 'fury+' | 'line' | 'vorpal'
export type Source = {
  trait?: Trait
  ammo?: 'primary' | 'special' | 'heavy'
  team?: boolean
  boss?: boolean
  baseMagazine?: number
  calibration?: string
  item?: string
  observed: number
  samples: number
  factor: number
  crit: number
  hits: string
  delay: number
  impact: number
  magazine: number
  reserve: number
  infinite: boolean
  rpm: number
  burst: number
  pause: number
  reload: number | null
  auto: number
  threshold: number
  refund: number
  useReserve: boolean
  precisionGap: number
  shared: boolean
  charges: number
  cooldown: number
  recovery: number
  skillBuff: number
  buffTime: number
  weaken: boolean
  blast: number
  fuse: number
  dot: number
  ticks: number
  period: number
  refresh: boolean
}
export const emptyCycle = (): Cycle => ({
  span: 15,
  hp: 0,
  shield: 0,
  reduction: 0,
  repeat: true,
  order: [],
  sources: {},
})
export const emptySource = (): Source => ({
  observed: 0,
  samples: 1,
  factor: 1,
  crit: 0,
  hits: '',
  delay: 0,
  impact: 0,
  magazine: 0,
  reserve: 0,
  infinite: false,
  rpm: 0,
  burst: 0,
  pause: 0,
  reload: null,
  auto: 0,
  threshold: 0,
  refund: 0,
  useReserve: false,
  precisionGap: 0,
  shared: false,
  charges: 1,
  cooldown: 0,
  recovery: 0,
  skillBuff: 0,
  buffTime: 0,
  weaken: false,
  blast: 0,
  fuse: 0,
  dot: 0,
  ticks: 0,
  period: 0,
  refresh: true,
})
export type Boost = (
  time: number,
  shot: number,
  after: (ordinal: number) => number | undefined,
  manual?: { time: number; gap: number },
  ownTrait?: boolean,
) => { factor: number; effects: string[]; strongest?: { group: number; value: number; name: string }[] }
export type EventKind = '命中' | '精准' | '未中' | '释放' | '爆炸' | '持续' | '装填' | '自动装填' | '返还'
export type Impact = {
  slot: Slot
  time: number
  kind: EventKind
  ordinal: number
  value: number
  total: number
  factor: number
  effects: string[]
  sequence?: number
  amount?: number
}
type Track = {
  slot: Slot
  shots: number
  reloads: number
  auto: number
  refunded: number
  remaining: number
  reserve: number
  total: number
  ready: number
  casts: number[]
  lastReload?: { time: number; gap: number }
  stow?: number
  consecutive: number
  burstIndex: number
  nextCharge: number[]
  landed: number
}
export const sourceBase = (s: Source) =>
  s.samples >= 1 && s.factor > 0 ? s.observed / s.samples / s.factor : 0
const seconds = (n: number) => Math.round(n * 1e9) / 1e9
const limit = 30000

function validate(slot: Slot, s: Source, mode: Mode) {
  if (
    ![
      s.observed,
      s.samples,
      s.factor,
      s.crit,
      s.delay,
      s.impact,
      s.blast,
      s.fuse,
      s.dot,
      s.ticks,
      s.period,
    ].every((x) => Number.isFinite(x) && x >= 0)
  )
    return '存在无效参数'
  if (!s.factor || !Number.isInteger(s.samples) || s.samples < 1) return '校准发数和倍率必须大于零'
  if (!Number.isFinite(sourceBase(s)) || s.factor < 1e-6) return '校准倍率过小，请核对实测值'
  const support = mode === 'pve' && !isGun(slot) && s.skillBuff > 0
  if (support && (!Number.isFinite(s.buffTime) || s.buffTime <= 0 || s.skillBuff > 500))
    return '请核对增益幅度与持续时间'
  if (!support && !s.observed && !s.blast && !s.dot && !(s.crit && s.hits.includes('2')))
    return '请输入实测伤害'
  if (
    (s.dot || s.ticks) &&
    (!s.dot || s.period <= 0 || !Number.isInteger(s.ticks) || s.ticks < 1 || s.ticks > 200)
  )
    return '请填完整持续伤害、次数和间隔'
  if (isGun(slot)) {
    if (!(
      s.rpm >= 0.001 &&
      s.rpm <= 3000 &&
      Number.isInteger(s.magazine) &&
      s.magazine > 0 &&
      s.magazine <= 1000
    ))
      return '请填写射速和弹匣'
    if (
      !Number.isInteger(s.reserve) ||
      s.reserve < 0 ||
      !Number.isFinite(s.auto) ||
      s.auto < 0 ||
      (s.reload != null && (!Number.isFinite(s.reload) || s.reload < 0))
    )
      return '请核对弹药与换弹参数'
    if (!/^[012]{0,100}$/.test(s.hits)) return '命中序列只允许 0、1、2'
    if (s.hits.includes('2') && !s.crit) return '请填写精准伤害'
    if (s.burst && (!Number.isInteger(s.burst) || s.burst < 2 || !(s.pause > 0)))
      return '请填写每组发数与组间间隔'
    if (
      (s.threshold || s.refund) &&
      (!Number.isInteger(s.threshold) || s.threshold <= 0 || !Number.isInteger(s.refund) || s.refund <= 0)
    )
      return '请同时填写连续精准次数和返还发数'
  } else if (
    !Number.isInteger(s.charges) ||
    s.charges < 1 ||
    s.charges > 8 ||
    !Number.isFinite(s.cooldown) ||
    s.cooldown < 0 ||
    !Number.isFinite(s.recovery) ||
    s.recovery < 0
  )
    return '请核对技能充能和恢复时间'
  return ''
}
const mark = (slot: Slot, s: Source): Track => ({
  slot,
  shots: 0,
  reloads: 0,
  auto: 0,
  refunded: 0,
  remaining: s.magazine,
  reserve: s.infinite ? Infinity : s.reserve,
  total: 0,
  ready: 0,
  casts: [],
  consecutive: 0,
  burstIndex: 0,
  nextCharge: [],
  landed: 0,
})

export function runCycle(c: Cycle, mode: Mode, boost?: Boost, span = c.span) {
  const traces: Impact[] = []
  let sequence = 0
  const tracks = new Map<Slot, Track>()
  const target = c.hp + (mode === 'pvp' ? c.shield : 0)
  const defense = mode === 'pvp' ? 1 - c.reduction / 100 : 1
  const empty = {
    span,
    traces,
    tracks,
    total: 0,
    dps: 0,
    target,
    killTime: undefined as number | undefined,
    firstHit: undefined as number | undefined,
    rounds: 0,
  }
  const fail = (reason: string) => ({ ...empty, reason })
  if (!Number.isFinite(span) || span < 0.1 || span > 300) return fail('输出窗口应在 0.1 至 300 秒之间')
  if (!Number.isFinite(target) || target < 0 || !Number.isFinite(defense) || defense < 0 || defense > 1)
    return fail('请核对目标参数')
  if (!c.order.length) return fail('选择一件武器或一个技能，开始编排。')
  if (c.order.length > 24) return fail('每轮最多 24 个动作')
  for (const { slot, count } of c.order) {
    const source = c.sources[slot]
    if (!slots.includes(slot) || !source || !Number.isInteger(count) || count < 1 || count > 1000)
      return fail('请核对动作与发数')
    const issue = validate(slot, source, mode)
    if (issue) return fail(slot + ' · ' + issue)
    if (!tracks.has(slot)) tracks.set(slot, mark(slot, source))
  }

  let now = 0,
    current: Slot | undefined,
    rounds = 0,
    actions = 0
  const hits = new Map<Slot, number[]>()
  const supports = [...tracks.values()].filter((t) => !isGun(t.slot) && c.sources[t.slot]!.skillBuff)
  // Resolve weapon empowerment and target vulnerability independently against the active plan.
  function fromSkills(at: number, linked?: ReturnType<Boost>) {
    if (!supports.length) return linked
    let factor = linked?.factor ?? 1
    let effects = linked?.effects ?? []
    const best = new Map((linked?.strongest ?? []).map((s) => [s.group, s]))
    for (const t of supports) {
      const s = c.sources[t.slot]!
      while (t.landed < t.casts.length && seconds(t.casts[t.landed] + s.impact) <= at) t.landed++
      if (!t.landed || at >= seconds(t.casts[t.landed - 1] + s.impact + s.buffTime)) continue
      const group = s.weaken ? 1 : 0,
        previous = best.get(group),
        value = s.skillBuff
      if ((previous?.value ?? 0) >= value) continue
      const name = t.slot + (s.weaken ? '减益' : '增益') + ' +' + value + '%'
      factor *= (100 + value) / (100 + (previous?.value ?? 0))
      effects = [...effects.filter((e) => e !== previous?.name), name]
      best.set(group, { group, value, name })
    }
    return { factor, effects }
  }
  const tooMany = () => fail('事件过多，请缩短窗口或减少持续伤害次数。')
  const transfer = (track: Track, s: Source, kind: '装填' | '自动装填', time: number) => {
    const amount = Math.min(s.magazine - track.remaining, track.reserve)
    if (!amount) return
    track.remaining += amount
    track.reserve -= amount
    track.burstIndex = 0
    track.consecutive = 0
    if (kind === '自动装填') track.auto++
    else track.reloads++
    traces.push({
      slot: track.slot,
      kind,
      time,
      amount,
      ordinal: track.shots,
      value: 0,
      total: 0,
      factor: 1,
      effects: [],
    })
  }
  function stowed(track: Track, s: Source, until: number) {
    if (track.stow == null || !s.auto) return
    const time = seconds(track.stow + s.auto)
    if (time <= until && time < span) transfer(track, s, '自动装填', time)
  }
  while (now < span) {
    let firstAction = true,
      earliest = Infinity
    for (const { slot, count } of c.order) {
      const s = c.sources[slot]!,
        track = tracks.get(slot)!,
        gun = isGun(slot)
      if (gun && track.remaining === 0 && !track.reserve) continue
      while (track.nextCharge.length && track.nextCharge[0] <= now) track.nextCharge.shift()
      if (!gun && track.nextCharge.length >= s.charges) {
        earliest = Math.min(earliest, track.nextCharge[0])
        continue
      }
      const entering = slot !== current
      if (entering && current) {
        tracks.get(current)!.stow = now
        sequence++
      }
      // Auto-load requires uninterrupted stow time. Draw time is excluded.
      if (gun && entering) stowed(track, s, now)
      track.stow = undefined
      current = slot
      if (entering || !gun) now = seconds(now + s.delay)
      for (let n = 0; n < (gun ? count : 1) && now < span; n++) {
        if (gun) {
          const needsReload = track.remaining === 0
          if (needsReload && !track.reserve) break
          if (needsReload && s.reload == null && seconds(track.ready) < span)
            return fail(slot + ' · 弹匣已空，请填末发到下匣首发的间隔')
          const before = now
          const fireTime = Math.max(track.ready, now + (needsReload ? (s.reload ?? 0) : 0))
          now = seconds(fireTime)
          if (now >= span) break
          // Keep the unrounded cadence for repeating rates such as 450 RPM.
          track.ready = fireTime
          if (needsReload) {
            sequence++
            transfer(track, s, '装填', now)
            track.lastReload = { time: now, gap: seconds(now - before) }
          }
        }
        if (firstAction) {
          rounds++
          firstAction = false
        }
        if (++actions > limit || traces.length + s.ticks + 4 > limit) return tooMany()
        const at = now
        const hit = gun && s.hits ? s.hits[track.shots % s.hits.length] : '1'
        const linked =
          mode === 'pve' && gun && s.shared && boost
            ? boost(at, track.shots, (i) => track.casts[i - 1], track.lastReload, !!s.trait)
            : undefined
        const applied = mode === 'pve' && gun ? fromSkills(at, linked) : undefined
        const factor = (applied?.factor ?? 1) * defense
        const ordinal = ++track.shots
        track.casts.push(at)
        const impact = seconds(at + s.impact)
        const push = (kind: EventKind, time: number, damage: number) => {
          if (time < span)
            traces.push({
              slot,
              kind,
              time,
              ordinal,
              sequence,
              value: damage * factor,
              total: 0,
              factor,
              effects: applied?.effects ?? [],
            })
        }
        if (hit === '0') push('未中', at, 0)
        else {
          const landed = hits.get(slot) ?? []
          landed.push(impact)
          hits.set(slot, landed)
          push(!gun ? '释放' : hit === '2' ? '精准' : '命中', impact, hit === '2' ? s.crit : sourceBase(s))
          if (s.blast) push('爆炸', seconds(impact + s.fuse), s.blast)
          for (let i = 1; i <= s.ticks; i++) {
            const time = seconds(impact + s.period * i)
            if (time >= span) break
            push('持续', time, s.dot)
          }
        }
        if (gun) {
          track.remaining--
          if (s.precisionGap && seconds(at - (track.casts.at(-2) ?? at)) > s.precisionGap)
            track.consecutive = 0
          track.consecutive = hit === '2' ? track.consecutive + 1 : 0
          if (s.threshold && track.consecutive === s.threshold) {
            const returned = Math.min(
              s.refund,
              s.magazine - track.remaining,
              s.useReserve ? track.reserve : Infinity,
            )
            track.remaining += returned
            if (s.useReserve) track.reserve -= returned
            track.refunded += returned
            track.consecutive = 0
            if (returned)
              traces.push({
                slot,
                kind: '返还',
                amount: returned,
                ordinal,
                time: at,
                value: 0,
                total: 0,
                factor: 1,
                effects: [],
              })
          }
          const endBurst = s.burst && ++track.burstIndex === s.burst
          if (endBurst) track.burstIndex = 0
          track.ready += Math.max(60 / s.rpm, endBurst ? s.pause : 0)
        } else {
          const previous = track.nextCharge.at(-1) ?? at
          track.nextCharge.push(s.cooldown ? seconds(Math.max(at, previous) + s.cooldown) : Infinity)
          now = seconds(at + s.recovery)
        }
      }
      if (now >= span) break
    }
    if (!c.repeat) break
    if (firstAction) {
      if (earliest >= span) break
      now = earliest
    }
  }
  for (const [slot, track] of tracks) if (isGun(slot)) stowed(track, c.sources[slot]!, span)
  // A refresh cancels remaining ticks at and after the next hit, even if it lands at the same instant.
  // Associate by successful ordinal to distinguish misses without scanning the full log per tick.
  const nextImpact = new Map<Slot, Map<number, number>>()
  for (const [slot, track] of tracks) {
    const s = c.sources[slot]!,
      landed = hits.get(slot)
    if (!landed?.length || !s.refresh || !s.dot) continue
    const next = new Map<number, number>()
    let k = 0
    track.casts.forEach((_, i) => {
      if (isGun(slot) && s.hits && s.hits[i % s.hits.length] === '0') return
      next.set(i + 1, landed[++k] ?? Infinity)
    })
    nextImpact.set(slot, next)
  }
  const log = traces
    .filter((e) => e.kind !== '持续' || e.time < (nextImpact.get(e.slot)?.get(e.ordinal) ?? Infinity))
    .sort((a, b) => a.time - b.time)
  if (mode === 'pve') applyTraits(log, c)
  let total = 0,
    carry = 0,
    firstHit: number | undefined,
    killTime: number | undefined
  for (const e of log) {
    if (e.value > 0) {
      firstHit ??= e.time
      const delta = e.value - carry,
        sum = total + delta
      carry = sum - total - delta
      total = sum
      tracks.get(e.slot)!.total += e.value
      if (target && total >= target * (1 - Number.EPSILON * 8)) killTime ??= e.time
    }
    e.total = total
  }
  return {
    traces: log,
    tracks,
    total,
    dps: total / span,
    span,
    target,
    killTime,
    firstHit,
    reason: '',
    rounds,
  }
}
export type CycleReport = ReturnType<typeof runCycle>

// Clarity PvE values (see docs/simulation.md). Resolve one selected direct-hit trait per source.
// Activation is evaluated on landing. The hit that triggered a buff never boosts itself.
function applyTraits(log: Impact[], cycle: Cycle) {
  const counters = new Map<
    Slot,
    { count: number; until: number; last: number; seen: Set<Slot>; sequence?: number }
  >()
  const weapons = slots.filter((k) => isGun(k) && cycle.sources[k]?.trait)
  if (!weapons.length) return
  for (const slot of weapons) counters.set(slot, { count: 0, until: 0, last: -Infinity, seen: new Set() })
  for (const e of log) {
    if (e.kind === '返还' || e.kind === '持续' || e.kind === '爆炸' || e.kind === '自动装填') continue
    const hit = e.kind === '精准' || e.kind === '命中'
    for (const slot of weapons) {
      const x = counters.get(slot)!,
        s = cycle.sources[slot]!,
        t = s.trait!
      let pct = 0,
        name = ''
      if (t === 'bait' || t === 'bait+') {
        if (!hit || e.value <= 0) continue
        if (e.time < x.until) {
          pct = 30
          name = '诱导推销'
        } else {
          if (seconds(e.time - x.last) > 7) x.seen.clear()
          x.last = e.time
          x.seen.add(e.slot)
          if (x.seen.size === 3) {
            x.until = seconds(e.time + (t === 'bait+' ? 11 : 10))
            x.seen.clear()
          }
        }
      } else if (t === 'fury' || t === 'fury+') {
        if (slot !== e.slot || !hit) continue
        // Firing order, not projectile arrival, determines stow and reload boundaries.
        if (x.sequence !== e.sequence) {
          x.count = 0
          x.sequence = e.sequence
        }
        if (e.time < x.until) {
          pct = 25
          name = '聚焦狂怒'
        }
        if (slot === e.slot && e.kind === '精准') {
          const cap = s.baseMagazine || s.magazine
          if (++x.count >= Math.ceil((cap * 35) / 100)) {
            x.count = 0
            x.until = seconds(e.time + (t === 'fury+' ? 12 : 11))
          }
        }
      } else if (t === 'line' && s.team && e.kind === '精准') {
        pct = 20
        name = '火线'
      } else if (t === 'vorpal' && s.boss && s.ammo) {
        pct = { primary: 20, special: 15, heavy: 10 }[s.ammo] || 0
        name = '斩首武器'
      }
      if (pct && hit && slot === e.slot) {
        e.factor *= 1 + pct / 100
        e.value *= 1 + pct / 100
        e.effects = [...e.effects, name + ' +' + pct + '%']
      }
    }
  }
}

export function orders(input: Cycle['order']) {
  const seen = new Set<string>()
  const output: Cycle['order'][] = []
  function add(order: Cycle['order']) {
    const key = JSON.stringify(order)
    if (!seen.has(key)) {
      seen.add(key)
      output.push(order)
    }
  }
  add(input)
  if (input.length <= 5) {
    function visit(head: Cycle['order'], tail: Cycle['order']) {
      if (!tail.length) add(head)
      for (let i = 0; i < tail.length; i++)
        visit([...head, tail[i]], [...tail.slice(0, i), ...tail.slice(i + 1)])
    }
    visit([], input)
  } else {
    for (let i = 1; i < input.length; i++) add([...input.slice(i), ...input.slice(0, i)])
    for (let i = 0; i < input.length && output.length < 120; i++)
      for (let j = i + 1; j < input.length && output.length < 120; j++) {
        const a = [...input]
        ;[a[i], a[j]] = [a[j], a[i]]
        add(a)
      }
  }
  return output
}
export const dpsAt = (report: CycleReport, seconds: number) => {
  const time = Math.min(report.span, seconds)
  return (report.traces.findLast((e) => e.time < time)?.total || 0) / (time || 1)
}

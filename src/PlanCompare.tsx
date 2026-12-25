import { useMemo } from 'react'
import { Scale, Target } from 'lucide-react'
import { cycleBoost, labelOf, roundedDamage, simulate, type LabPlan, type Report } from './labEngine'
import { runCycle, type Mode, type CycleReport, isGun } from './cycleEngine'
import { stats } from './ownedPlan'
import type { Item } from './core'

function points(p: LabPlan, j: number) {
  return p.stats.reduce((n, row) => n + row[j], 0)
}
const effective = (p: LabPlan, j: number) => Math.min(200, points(p, j))
const numberText = (n: number) => roundedDamage(n).toLocaleString('zh-CN')

export function ArmorGoals({ p, patch }: { p: LabPlan; patch: (changes: Partial<LabPlan>) => void }) {
  return (
    <section className="labCard">
      <h3>
        <Target size={16} />
        护甲目标
      </h3>
      <p>填入想达到的护甲点数。进度按有效点数计算，目标随方案保存。</p>
      <div className="labGoals">
        {stats.map((name, i) => {
          const value = effective(p, i)
          const target = p.goals?.[i] || 0
          const done = target > 0 && value >= target
          return (
            <div key={name}>
              <label>
                {name}
                <input
                  type="number"
                  min={0}
                  max={200}
                  step={1}
                  placeholder="未设置"
                  aria-label={name + '目标'}
                  value={target || ''}
                  onChange={(e) => {
                    const v = Math.min(200, Math.max(0, Math.floor(Number(e.target.value))))
                    patch({ goals: stats.map((_, j) => (j === i ? v : p.goals?.[j] || 0)) })
                  }}
                />
              </label>
              <div className={'labMeter ' + (done ? 'done' : '')}>
                <i style={{ width: Math.min(100, (100 * value) / (target || 200)) + '%' }} />
              </div>
              <small>
                {value} 点{!target ? '' : done ? ' · 已达标' : ' · 还差 ' + (target - value)}
              </small>
            </div>
          )
        })}
      </div>
    </section>
  )
}

type CompareProps = {
  p: LabPlan
  reference?: LabPlan
  choose: (snapshot?: LabPlan) => void
  plans: LabPlan[]
  lookup: Map<string, Item>
}
function numeric(label: string, current?: number, previous?: number, precise = false) {
  const asShown = (n: number) => (precise ? Number(n.toFixed(2)) : roundedDamage(n))
  const display = (n: number) =>
    precise ? asShown(n).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) : numberText(n)
  const diff = current != null && previous != null ? asShown(current) - asShown(previous) : undefined
  const rate =
    diff && previous && current != null && asShown(previous) > 0
      ? ' (' + (diff > 0 ? '+' : '') + ((current / previous - 1) * 100).toFixed(1) + '%)'
      : ''
  return (
    <tr key={label}>
      <th scope="row">{label}</th>
      <td>{previous == null ? '—' : display(previous)}</td>
      <td>{current == null ? '—' : display(current)}</td>
      <td className={diff ? (diff > 0 ? 'labHigher' : 'warn') : ''}>
        {diff == null ? '—' : (diff > 0 ? '+' : '') + display(diff) + rate}
      </td>
    </tr>
  )
}
function description(r: Report, lookup: Map<string, Item>) {
  return (
    <div>
      <strong>{lookup.get(r.sim.weapon)?.title || '手动参数'}</strong>
      <small>
        {r.sim.rpm || '—'} 发/分 · 弹匣 {r.sim.magazine || '—'} · 备弹{' '}
        {r.sim.infinite ? '无限' : r.sim.reserve} · 换弹 {r.sim.reload ?? '—'} 秒
      </small>
      <small>
        命中率 {r.sim.accuracy}% · 精确占比 {r.sim.precision}% · 首发 {r.sim.delay} 秒
      </small>
      {r.reason && <small className="warn">{r.reason}</small>}
    </div>
  )
}
function value(r: Report, n: number) {
  return r.reason ? undefined : n
}

function modifiers(report: Report) {
  return report.rules.length
    ? report.rules.map((rule) => (
        <small key={rule.id}>
          {labelOf(rule)} +{rule.value}%
          {!report.reason && ' · ' + report.counts[rule.id].used + '/' + report.shots.length + ' 发'}
        </small>
      ))
    : '无增益'
}

function CycleComparison({ p, reference, mode }: { p: LabPlan; reference: LabPlan; mode: Mode }) {
  const c = p.cycles?.[mode],
    other = reference.cycles?.[mode]
  const mine = useMemo(() => c && runCycle(c, mode, cycleBoost(p)), [c, p, mode])
  const before = useMemo(
    () => other && runCycle(other, mode, cycleBoost(reference), c?.span),
    [other, reference, mode, c?.span],
  )
  if (!c?.order.length || !mine) return null
  const names = (r: typeof c) =>
    r.order.map((a) => a.slot + (isGun(a.slot) ? ' × ' + a.count : '')).join(' → ')
  const clock = (r: CycleReport) =>
    r.killTime == null ? (r.target ? '未达到' : '—') : Number(r.killTime.toFixed(4)) + ' 秒'
  const ttk = (r: CycleReport) =>
    r.killTime != null && r.firstHit != null ? Number((r.killTime - r.firstHit).toFixed(4)) + ' 秒' : '—'
  const comparable =
    other &&
    c.hp === other.hp &&
    (mode === 'pve' || (c.shield === other.shield && c.reduction === other.reduction))
  return (
    <>
      <tr>
        <th colSpan={4}>
          输出循环 · {mode === 'pve' ? 'PvE' : 'PvP'} · {c.span} 秒
        </th>
      </tr>
      <tr>
        <th>动作顺序</th>
        <td>{other?.order.length ? names(other) : '未设置'}</td>
        <td>{names(c)}</td>
        <td>—</td>
      </tr>
      {!before || before.reason || mine.reason || !comparable ? (
        <tr>
          <td colSpan={4} className="warn">
            {mine.reason ||
              (!before || !other?.order.length
                ? '对照方案未保存此模式的循环。'
                : before.reason || '双方目标或减伤不同，请统一条件后再比较。')}
          </td>
        </tr>
      ) : (
        <>
          {numeric('循环总伤害', mine.total, before.total, true)}
          {numeric('循环 DPS', mine.dps, before.dps, true)}
          <tr>
            <th>达到目标</th>
            <td>{clock(before)}</td>
            <td>{clock(mine)}</td>
            <td>—</td>
          </tr>
          {mode === 'pvp' && (
            <tr>
              <th>首伤起算 TTK</th>
              <td>{ttk(before)}</td>
              <td>{ttk(mine)}</td>
              <td>—</td>
            </tr>
          )}
          {[...new Set([...mine.tracks.keys(), ...before.tracks.keys()])].map((slot) =>
            numeric(
              slot + ' 伤害',
              mine.tracks.get(slot)?.total ?? 0,
              before.tracks.get(slot)?.total ?? 0,
              true,
            ),
          )}
        </>
      )}
    </>
  )
}
export function PlanCompare({ p, reference, choose, plans, lookup }: CompareProps) {
  const draft = useMemo(() => simulate(p), [p])
  const other = useMemo(
    () => (reference ? simulate(reference, draft.span) : undefined),
    [reference, draft.span],
  )
  const changed = [...new Set([...Object.keys(p.picks), ...Object.keys(reference?.picks || {})])].filter(
    (k) => (p.picks[k] || '') !== (reference?.picks[k] || ''),
  )
  const itemName = (id: string) => (id ? lookup.get(id)?.title || '图鉴未收录' : '空')
  const selected = plans.find((t) => t === reference)
  return (
    <section className="labCard labCompare">
      <div className="split wrap">
        <h3>
          <Scale size={16} />
          对照与当前草稿
        </h3>
        <select
          aria-label="对照方案"
          value={selected?.id || (reference ? 'snapshot' : '')}
          onChange={(e) => choose(plans.find((t) => t.id === e.target.value))}
        >
          <option value="">请选择已保存的方案</option>
          {reference && !selected && <option value="snapshot">本次对照 · {reference.name}</option>}
          {plans.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} · {t.role} / {t.element}
            </option>
          ))}
        </select>
      </div>
      <p>
        点击「设为对照」锁定草稿，或选择已保存的方案。锁定内容只在本次实验室页面保留。各模式按当前草稿的窗口时长重算，请核对双方的实测环境。
      </p>
      {reference && other && (
        <table>
          <thead>
            <tr>
              <th>指标</th>
              <th>对照 · {reference.name}</th>
              <th>当前 · {p.name}</th>
              <th>当前减对照</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th>职业与分支</th>
              <td>
                {reference.role} · {reference.element}
              </td>
              <td>
                {p.role} · {p.element}
              </td>
              <td>—</td>
            </tr>
            <CycleComparison p={p} reference={reference} mode="pve" />
            <CycleComparison p={p} reference={reference} mode="pvp" />
            <tr>
              <th colSpan={4}>单武器 · PvE · {draft.span} 秒</th>
            </tr>
            <tr>
              <th>测试条件</th>
              <td>{description(other, lookup)}</td>
              <td>{description(draft, lookup)}</td>
              <td>—</td>
            </tr>
            {numeric('基础单发', p.base || undefined, reference.base || undefined)}
            {numeric('首发命中', p.base ? draft.hit : undefined, reference.base ? other.hit : undefined)}
            {numeric('窗口 DPS', value(draft, draft.dps), value(other, other.dps))}
            {numeric('总伤害', value(draft, draft.total), value(other, other.total))}
            {numeric('无增益总伤害', value(draft, draft.unbuffed), value(other, other.unbuffed))}
            {numeric('射击发数', value(draft, draft.shots.length), value(other, other.shots.length))}
            {numeric('换弹次数', value(draft, draft.reloads), value(other, other.reloads))}
            <tr>
              <th>增益与计入发数</th>
              <td>{modifiers(other)}</td>
              <td>{modifiers(draft)}</td>
              <td>—</td>
            </tr>
            <tr>
              <th colSpan={4}>护甲有效点数</th>
            </tr>
            {stats.map((name, i) => numeric(name, effective(p, i), effective(reference, i)))}
            <tr>
              <th colSpan={4}>装备与技能 · {changed.length} 项变化</th>
            </tr>
            {changed.map((name) => (
              <tr key={name}>
                <th>{name}</th>
                <td>{itemName(reference.picks[name])}</td>
                <td>{itemName(p.picks[name])}</td>
                <td>—</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

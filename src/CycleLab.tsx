import { useMemo, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  CirclePlus,
  Clock3,
  Crosshair,
  Plus,
  Repeat2,
  Sparkles,
  X,
} from 'lucide-react'
import { cycleBoost, enabled, labelOf, panel, rotation, type LabPlan } from './labEngine'
import {
  emptyCycle,
  emptySource,
  isGun,
  runCycle,
  slots,
  sourceBase,
  type Cycle,
  type Mode,
  type Slot,
  type Source,
  type CycleReport,
} from './cycleEngine'
import type { Item } from './core'
import { Icon } from './ui'
import './cycleLab.css'
import { SequenceStudy, TraitEditor } from './SequenceStudy'

type Props = { p: LabPlan; patch: (changes: Partial<LabPlan>) => void; lookup: Map<string, Item> }
type NumberProps = {
  label: string
  value: number | null
  set: (n: number) => void
  hint?: string
  max?: number
  whole?: boolean
  clear?: () => void
}
const fmt = (value: number, digits = 2) => value.toLocaleString('zh-CN', { maximumFractionDigits: digits })
const palette = ['#a88bf9', '#62d6d2', '#f2be76', '#89b6f3', '#eb94b6', '#9ec988', '#c9b2f2']
const color = (slot: Slot) => palette[slots.indexOf(slot)]
const modeLabel = (mode: Mode) => (mode === 'pve' ? 'PvE' : 'PvP')
const summary = (n: number | undefined) => (n == null ? '—' : fmt(n, 3) + ' 秒')
function Num({ label, value, set, hint, max = 300, whole, clear }: NumberProps) {
  return (
    <label>
      {label}
      <input
        aria-label={label}
        type="number"
        min={0}
        max={max}
        step={whole ? 1 : 'any'}
        value={value == null || (hint && value === 0) ? '' : value}
        placeholder={hint}
        onChange={(e) => {
          if (!e.target.value && clear) return clear()
          const n = Number(e.target.value)
          if (Number.isFinite(n)) set(Math.min(max, Math.max(0, whole ? Math.floor(n) : n)))
        }}
      />
    </label>
  )
}
function fieldsFor(item?: Item): Source {
  return {
    ...emptySource(),
    item: item?.id,
    ...(item?.category === '武器' ? { ...panel(item), infinite: item.tags.includes('主要弹药') } : {}),
  }
}
const heading = (s: Slot, id: string | undefined, lookup: Map<string, Item>) =>
  id ? lookup.get(id)?.title || '图鉴未收录' : s
function Parameters({
  p,
  lookup,
  mode,
  slot,
  s,
  save,
}: {
  p: LabPlan
  lookup: Map<string, Item>
  mode: Mode
  slot: Slot
  s: Source
  save: (source: Source) => void
}) {
  const gun = isGun(slot),
    item = lookup.get(s.item || ''),
    pick = lookup.get(p.picks[slot])
  const patch = (change: Partial<Source>) => save({ ...s, ...change })
  type Numeric = { [K in keyof Source]-?: Source[K] extends number | null ? K : never }[keyof Source]
  function field(key: Numeric, label: string, max = 300, whole = false, hint?: string) {
    return (
      <Num
        label={label}
        value={s[key]}
        set={(n) => patch({ [key]: n })}
        clear={key === 'reload' ? () => patch({ reload: null }) : undefined}
        max={max}
        whole={whole}
        hint={hint}
      />
    )
  }
  const rules = enabled(p)
  const imported = rotation(p)
  const canImport =
    mode === 'pve' &&
    gun &&
    p.base > 0 &&
    s.item === p.picks[slot] &&
    (!imported.weapon || imported.weapon === s.item)
  const observed = gun ? '身体伤害实测值' : '技能直接伤害'
  const stale = s.item && s.item !== p.picks[slot]
  return (
    <section className="labCard cycleEditor">
      <div className="split wrap">
        <div className="cycleName">
          {item ? <Icon item={item} /> : gun ? <Crosshair size={20} /> : <Sparkles size={20} />}
          <div>
            <h3>{heading(slot, s.item, lookup)}</h3>
            <small>
              {item ? slot + ' · 记录本次测试的面板参数' : slot + ' · 手动输入'}　{modeLabel(mode)}
            </small>
          </div>
        </div>
        <div className="actions">
          {pick && s.item !== pick.id && (
            <button className="btn" title="替换本栏位的所有参数" onClick={() => save(fieldsFor(pick))}>
              改用 {pick.title} 并重填
            </button>
          )}
          {canImport && (
            <button
              className="btn"
              title="覆盖身体和精准伤害、射速、弹匣与备弹。请另填命中序列"
              onClick={() =>
                patch({
                  observed: p.base,
                  samples: 1,
                  factor: 1,
                  crit: imported.critBase,
                  rpm: imported.rpm || s.rpm,
                  magazine: imported.magazine || s.magazine,
                  reserve: imported.reserve,
                  reload: imported.reload,
                  infinite: imported.infinite,
                })
              }
            >
              带入单武器实测
            </button>
          )}
        </div>
      </div>
      {gun && <TraitEditor s={s} slot={slot} item={item} mode={mode} patch={patch} />}
      {stale && <p className="warn">该测试与当前配装不同，仍使用原记录。</p>}
      <div className="cycleInputs">
        {field('observed', observed, 1e9, false, '填写实测值')}
        {gun && field('crit', '精准基础伤害', 1e9, false, '有精准时填')}
        {gun && field('rpm', '匣内射速（发/分）', 3000, false, '填写射速')}
        {gun && field('magazine', '弹匣（发）', 1000, true, '填写容量')}
        {field('delay', gun ? '起手 / 切入（秒）' : '施放前摇（秒）')}
        {!gun && field('charges', '初始充能数', 8, true)}
        {!gun && field('cooldown', '单次充能（秒）', 10000, false, '不恢复')}
        {!gun && field('recovery', '施放后摇（秒）')}
      </div>
      {gun ? (
        <div className="cycleInputs">
          <label>
            命中序列
            <input
              aria-label="命中序列"
              type="text"
              inputMode="numeric"
              placeholder="默认全为身体"
              maxLength={100}
              value={s.hits}
              onChange={(e) => patch({ hits: e.target.value.replace(/\s/g, '') })}
            />
          </label>
          {field('reload', '换弹间隔（秒）', 300, false, '如需手动换弹')}
          {!s.infinite && field('reserve', '首匣外备弹', 100000, true)}
          <label className="labInfinite">
            <input
              type="checkbox"
              checked={s.infinite}
              onChange={(e) => patch({ infinite: e.target.checked })}
            />
            无限备弹
          </label>
          {mode === 'pve' && (
            <label className="labInfinite">
              <input
                type="checkbox"
                checked={s.shared}
                onChange={(e) => patch({ shared: e.target.checked })}
              />
              套用增益模拟
            </label>
          )}
        </div>
      ) : null}
      <p>
        {gun
          ? '1 身体、2 精准、0 未中，序列按此武器累计发数循环。换弹按末发到下一匣首发计时。'
          : '从满充能开始，消耗后按顺序恢复。暂未充好时跳过此动作，所有动作都在冷却时等到最早可用。'}
      </p>
      {gun && mode === 'pve' && s.shared && (
        <p className="cycleDetail">
          {rules.length
            ? '将按此武器的发射时点套用 ' +
              rules.map((r) => labelOf(r) + ' +' + r.value + '%').join(' · ') +
              '。请核对元素和触发条件。'
            : '暂未选择增益，请先到「增益模拟」中配置。'}
        </p>
      )}
      {!gun && mode === 'pve' && (
        <details>
          <summary>
            技能联动{' '}
            <span>
              {s.skillBuff
                ? (s.weaken ? '目标减益' : '武器增益') + ' +' + s.skillBuff + '% · ' + s.buffTime + ' 秒'
                : '关闭'}
            </span>
          </summary>
          <div className="cycleInputs">
            <label>
              效果类型
              <select
                aria-label="技能效果类型"
                value={s.weaken ? 'target' : 'weapon'}
                onChange={(e) => patch({ weaken: e.target.value === 'target' })}
              >
                <option value="weapon">全局武器增益</option>
                <option value="target">目标减益</option>
              </select>
            </label>
            {field('skillBuff', '实测加成（%）', 500)}
            {field('buffTime', '效果持续（秒）')}
          </div>
          <p>
            技能命中后，后续所有武器按发射时刻计入。已启用的同组效果取最高值，重复释放刷新持续时间。纯辅助技能可留空直接伤害。
          </p>
        </details>
      )}
      <details>
        <summary>
          反算基础伤害 <span>{s.observed && sourceBase(s) > 0 ? fmt(sourceBase(s), 4) : '按实测值'}</span>
        </summary>
        <div className="cycleInputs">
          {field('samples', gun ? '同条件命中数' : '同条件释放数', 10000, true)}
          {field('factor', '实测时已知总倍率', 1000)}
          <div className="cycleResult">
            {s.samples && s.factor
              ? fmt(s.observed) +
                ' ÷ ' +
                fmt(s.samples) +
                ' ÷ ' +
                fmt(s.factor, 5) +
                ' = ' +
                fmt(sourceBase(s), 5)
              : '检查发数与倍率'}
          </div>
        </div>
        <p>
          用同目标、距离和部位的直接伤害合计反算。未增伤时倍率填
          1。精准、爆炸、持续伤害单独输入基础值，避免重复记录。
        </p>
      </details>
      {gun && (
        <details>
          <summary>
            点射、弹药返还与自动装填{' '}
            <span>
              {[
                s.burst ? '每组 ' + s.burst + ' 发' : '',
                s.threshold ? s.threshold + ' 精准返 ' + s.refund : '',
                s.auto ? '收枪 ' + s.auto + ' 秒' : '',
              ]
                .filter(Boolean)
                .join(' · ') || '关闭'}
            </span>
          </summary>
          <div className="cycleInputs">
            {field('burst', '每组发数', 100, true, '连续射击')}
            {field('pause', '组间间隔（秒）')}
            {field('threshold', '连续精准次数', 1000, true)}
            {field('refund', '返还（发）', 1000, true)}
            {field('precisionGap', '精准间隔上限（秒）', 300, false, '不限制')}
            {field('auto', '收枪装填（秒）')}
          </div>
          <label className="labInfinite">
            <input
              type="checkbox"
              checked={!!s.useReserve}
              onChange={(e) => patch({ useReserve: e.target.checked })}
            />
            返还子弹从备弹扣除
          </label>
          <p>
            点射使用组内射速，间隔从一组末发到下一组首发。连续精准补入弹匣，装填或非精准重置计数。收枪达到设定时间会消耗备弹装填。
          </p>
        </details>
      )}
      <details>
        <summary>
          弹道、延迟爆炸与持续伤害{' '}
          <span>
            {[
              s.impact ? '飞行 ' + s.impact + ' 秒' : '',
              s.blast ? '爆炸 ' + fmt(s.blast) : '',
              s.dot ? fmt(s.dot) + ' × ' + s.ticks : '',
            ]
              .filter(Boolean)
              .join(' · ') || '关闭'}
          </span>
        </summary>
        <div className="cycleInputs">
          {field('impact', '命中延迟（秒）')}
          {field('blast', '爆炸基础伤害', 1e9)}
          {field('fuse', '引信（秒）')}
          {field('dot', '每跳基础伤害', 1e9)}
          {field('ticks', '跳数', 200, true)}
          {field('period', '每跳间隔（秒）')}
        </div>
        <label className="labInfinite">
          <input type="checkbox" checked={s.refresh} onChange={(e) => patch({ refresh: e.target.checked })} />
          同一来源再次命中时刷新持续伤害
        </label>
        <p>
          引信与首跳均从命中时刻计时。取消勾选可让多次持续伤害叠加。各段沿用发射时的倍率，换枪后继续结算。
        </p>
      </details>
    </section>
  )
}

export function CycleLab({ p, patch, lookup }: Props) {
  const mode = p.cycles?.mode ?? 'pve'
  const cycle = p.cycles?.[mode] ?? emptyCycle()
  const [index, select] = useState(0)
  const selected = Math.min(index, cycle.order.length - 1)
  const step = cycle.order[selected]
  const update = (changes: Partial<Cycle>) =>
    patch({ cycles: { ...p.cycles, mode, [mode]: { ...cycle, ...changes } } })
  const result = useMemo(() => runCycle(cycle, mode, cycleBoost(p)), [cycle, mode, p])
  const append = (slot: Slot) => {
    if (cycle.order.length >= 24) return
    const source = cycle.sources[slot] ?? fieldsFor(lookup.get(p.picks[slot]))
    const next = cycle.order.concat({ slot, count: 1 })
    update({ sources: { ...cycle.sources, [slot]: source }, order: next })
    select(next.length - 1)
  }
  const shift = (delta: number) => {
    const target = selected + delta
    if (target < 0 || target >= cycle.order.length) return
    const next = [...cycle.order]
    next.splice(target, 0, ...next.splice(selected, 1))
    update({ order: next })
    select(target)
  }
  const pvp = mode === 'pvp'
  return (
    <div className="cycleLab">
      <section className="labCard cycleHead">
        <div className="cycleMode" role="group" aria-label="循环环境">
          {(['pve', 'pvp'] as const).map((m) => (
            <button
              key={m}
              aria-pressed={mode === m}
              onClick={() => {
                select(0)
                patch({ cycles: { ...p.cycles, mode: m } })
              }}
            >
              {modeLabel(m)}
            </button>
          ))}
        </div>
        <Num label="循环窗口（秒）" value={cycle.span} set={(span) => update({ span })} />
        <Num
          label={pvp ? '对手生命值' : '目标生命值'}
          value={cycle.hp}
          hint="可选"
          max={1e12}
          set={(hp) => update({ hp })}
        />
        {pvp && <Num label="额外护盾" value={cycle.shield} max={1e9} set={(shield) => update({ shield })} />}
        {pvp && (
          <Num
            label="目标减伤（%）"
            value={cycle.reduction}
            max={100}
            set={(reduction) => update({ reduction })}
          />
        )}
        <label className="labInfinite">
          <input
            type="checkbox"
            checked={cycle.repeat}
            onChange={(e) => update({ repeat: e.target.checked })}
          />
          <Repeat2 size={14} />
          重复循环
        </label>
        <p>
          {pvp
            ? '仅使用单独录入的 PvP 实测值，不继承 PvE 倍率。生命值不含本页另计的额外护盾。'
            : '每个动作使用当前栏位的参数。武器可单独套用增益，技能按实测计算。所有修改随方案保存。'}
        </p>
      </section>
      <section className="labCard cycleOrder">
        <div className="split wrap">
          <h3>
            <ArrowRightLeft size={16} />
            动作顺序
          </h3>
          <small>
            {cycle.order.length} / 24　{cycle.repeat ? '循环至窗口结束' : '仅执行一轮'}
          </small>
        </div>
        <div className="cycleAdd">
          {slots.map((slot) => (
            <button
              key={slot}
              aria-label={'追加' + slot}
              className="btn"
              disabled={cycle.order.length >= 24}
              onClick={() => append(slot)}
              title={heading(slot, cycle.sources[slot]?.item || p.picks[slot], lookup)}
            >
              <Plus size={13} color={color(slot)} />
              {slot}
            </button>
          ))}
        </div>
        {!step ? (
          <p className="cycleStart">
            <CirclePlus size={18} />
            先添加起手武器或技能。可重复添加同一栏位，逐步编排切换顺序。
          </p>
        ) : (
          <>
            <div className="cycleSequence">
              {cycle.order.map(({ slot, count }, i) => (
                <button
                  key={i}
                  aria-pressed={i === selected}
                  onClick={() => select(i)}
                  title={'编辑动作 ' + (i + 1)}
                >
                  <small style={{ color: color(slot) }}>{String(i + 1).padStart(2, '0')}</small>
                  {heading(slot, cycle.sources[slot]?.item, lookup)}
                  {isGun(slot) && <b>× {count}</b>}
                </button>
              ))}
            </div>
            <div className="cycleTools">
              {isGun(step.slot) && (
                <Num
                  label="本动作发数"
                  value={step.count}
                  set={(count) =>
                    update({ order: cycle.order.map((s, i) => (i === selected ? { ...s, count } : s)) })
                  }
                  whole
                  max={1000}
                />
              )}
              <button className="btn" disabled={!selected} onClick={() => shift(-1)} aria-label="动作前移">
                <ArrowLeft size={16} />
              </button>
              <button
                className="btn"
                disabled={selected === cycle.order.length - 1}
                onClick={() => shift(1)}
                aria-label="动作后移"
              >
                <ArrowRight size={16} />
              </button>
              <button
                className="btn"
                onClick={() => {
                  update({ order: cycle.order.filter((_, i) => i !== selected) })
                  select(Math.max(0, selected - 1))
                }}
              >
                <X size={15} />
                移出循环
              </button>
              {result.reason ? (
                <small>同栏位共享弹药、充能与命中序列</small>
              ) : (
                <button
                  className="link cycleJump"
                  onClick={(e) =>
                    e.currentTarget
                      .closest('.cycleLab')
                      ?.querySelector('.cycleReport')
                      ?.scrollIntoView({ block: 'start' })
                  }
                >
                  DPS {fmt(result.dps)} · 查看明细 <ArrowRight size={14} />
                </button>
              )}
            </div>
            {new Set(cycle.order.map((m) => m.slot)).size > 1 &&
              cycle.order.some((a) => isGun(a.slot) && !cycle.sources[a.slot]?.delay) && (
                <p className="warn">有武器的切入时间为零，会按瞬间切换计算。请按实测补全。</p>
              )}
          </>
        )}
      </section>
      {step && !result.reason && (
        <SequenceStudy
          cycle={cycle}
          p={p}
          mode={mode}
          result={result}
          apply={(order) => {
            update({ order })
            select(0)
          }}
        />
      )}
      {step && (
        <Parameters
          p={p}
          lookup={lookup}
          mode={mode}
          key={mode + step.slot}
          slot={step.slot}
          s={cycle.sources[step.slot]!}
          save={(s) => update({ sources: { ...cycle.sources, [step.slot]: s } })}
        />
      )}
      {step && <CycleView report={result} mode={mode} cycle={cycle} lookup={lookup} />}
    </div>
  )
}

function CycleView({
  report: r,
  mode,
  cycle,
  lookup,
}: {
  report: CycleReport
  mode: Mode
  cycle: Cycle
  lookup: Map<string, Item>
}) {
  const [focus, set] = useState(0)
  const [filter, choose] = useState<Slot | ''>('')
  const active = filter && r.tracks.has(filter) ? filter : ''
  const log = useMemo(() => (active ? r.traces.filter((e) => e.slot === active) : r.traces), [r, active])
  const i = Math.min(log.length - 1, focus)
  const e = log[i]
  const bars = useMemo(() => {
    const bins = Array.from({ length: 100 }, () => ({ damage: 0, key: 0, amounts: new Map<Slot, number>() }))
    let peak = 0
    log.forEach((entry, k) => {
      const bin = bins[Math.min(99, Math.floor((entry.time / r.span) * 100))]
      bin.damage += entry.value
      if (!bin.amounts.size) bin.key = k
      bin.amounts.set(entry.slot, (bin.amounts.get(entry.slot) ?? 0) + entry.value)
      peak = Math.max(peak, bin.damage)
    })
    return {
      bins: bins.map((b) => {
        let cumulative = 0
        const stops = [...b.amounts].map(([slot, value]) => {
          const start = cumulative
          cumulative += b.damage ? (100 * value) / b.damage : 100
          return color(slot) + ' ' + start + '% ' + cumulative + '%'
        })
        return { ...b, paint: stops.length ? 'linear-gradient(to top,' + stops.join(',') + ')' : undefined }
      }),
      peak,
    }
  }, [log, r.span])
  if (r.reason)
    return (
      <section className="labCard cycleMessage" role="status">
        {r.reason}
      </section>
    )
  const ttk = mode === 'pvp' && r.killTime != null && r.firstHit != null ? r.killTime - r.firstHit : undefined
  const start = Math.max(0, Math.min(i - 2, log.length - 5))
  return (
    <section className="labCard cycleReport">
      <div className="split wrap">
        <h3>
          <Clock3 size={16} />
          循环结果
        </h3>
        <small>
          {r.rounds} 轮 · {r.span} 秒 · {r.traces.length} 个事件
        </small>
      </div>
      <div className="cycleScores" aria-live="polite">
        <div>
          <small>总伤害</small>
          <b>{fmt(r.total)}</b>
        </div>
        <div>
          <small>窗口 DPS</small>
          <b>{fmt(r.dps)}</b>
        </div>
        <div>
          <small>首次达到目标</small>
          <b>{r.target && r.killTime == null ? '未达到' : summary(r.killTime)}</b>
        </div>
        {mode === 'pvp' && (
          <div>
            <small>首伤起算 TTK</small>
            <b>{summary(ttk)}</b>
          </div>
        )}
      </div>
      <div className="cycleContributions">
        {[...r.tracks].map(([slot, track]) => (
          <button
            key={slot}
            onClick={() => {
              choose(slot === active ? '' : slot)
              set(0)
            }}
            aria-pressed={active === slot}
          >
            <div>
              <strong>{heading(slot, cycle.sources[slot]?.item, lookup)}</strong>
              <span>{fmt(track.total)}</span>
            </div>
            <div className="labMeter">
              <i
                style={{
                  width: (r.total ? (track.total / r.total) * 100 : 0) + '%',
                  backgroundColor: color(slot),
                }}
              />
            </div>
            <small>
              {isGun(slot)
                ? track.shots +
                  ' 发 · 装填 ' +
                  track.reloads +
                  ' · 自动 ' +
                  track.auto +
                  ' · 返还 ' +
                  track.refunded +
                  ' · 剩 ' +
                  track.remaining +
                  ' / ' +
                  (track.reserve === Infinity ? '∞' : track.reserve)
                : '释放 ' + track.shots + ' 次'}
            </small>
          </button>
        ))}
      </div>
      <div className="split wrap cycleLegend">
        <span>
          {active || '全部来源'} · 每格 {fmt(r.span / 100, 4)} 秒内的伤害
        </span>
        {active ? (
          <button
            className="link"
            onClick={() => {
              choose('')
              set(0)
            }}
          >
            显示全部
          </button>
        ) : (
          <small>点击上方栏位可单独查看</small>
        )}
      </div>
      {e ? (
        <>
          <div className="cycleBars" aria-label="分段伤害">
            {bars.bins.map((b, j) => (
              <button
                key={j}
                title={
                  fmt((j * r.span) / 100, 4) +
                  ' 秒 · ' +
                  fmt(b.damage) +
                  [...b.amounts].map(([s, n]) => ' · ' + s + ' ' + fmt(n)).join('')
                }
                disabled={!b.amounts.size}
                tabIndex={-1}
                onClick={() => set(b.key)}
                className={Math.floor((e.time / r.span) * 100) === j ? 'selected' : ''}
              >
                {b.paint && (
                  <i
                    style={{
                      height: Math.max(4, (b.damage / (bars.peak || 1)) * 100) + '%',
                      background: b.paint,
                    }}
                  />
                )}
              </button>
            ))}
          </div>
          <div className="split">
            <small>0 秒</small>
            <small>{fmt(r.span / 2)} 秒</small>
            <small>{fmt(r.span)} 秒</small>
          </div>
          <div className="cycleSeek">
            <button className="icon" disabled={i <= 0} onClick={() => set(i - 1)} aria-label="上一个事件">
              <ArrowLeft size={15} />
            </button>
            <input
              aria-label="查看循环事件"
              type="range"
              min={1}
              max={log.length}
              value={i + 1}
              onChange={(ev) => set(Number(ev.target.value) - 1)}
            />
            <button
              className="icon"
              disabled={i + 1 === log.length}
              onClick={() => set(i + 1)}
              aria-label="下一个事件"
            >
              <ArrowRight size={15} />
            </button>
            <small>
              {i + 1} / {log.length}
            </small>
          </div>
          <div className="cycleRows">
            <div>
              <span>时刻</span>
              <span>动作</span>
              <span>伤害</span>
              <span>总累计</span>
            </div>
            {log.slice(start, start + 5).map((entry, j) => (
              <button key={j} aria-pressed={start + j === i} onClick={() => set(start + j)}>
                <span>{fmt(entry.time, 4)} s</span>
                <span style={{ color: color(entry.slot) }}>
                  {entry.slot} #{entry.ordinal} · {entry.kind}
                  {entry.amount ? ' +' + entry.amount + ' 发' : ''}
                </span>
                <span>{entry.amount ? '—' : fmt(entry.value)}</span>
                <span>{fmt(entry.total)}</span>
              </button>
            ))}
          </div>
          <p>
            {e.amount
              ? '弹药变动 · 不计入伤害'
              : '倍率 × ' + fmt(e.factor, 5) + (e.effects.length ? '　' + e.effects.join(' · ') : '')}
            　·　累计与目标按全部来源计算，达到目标后仍模拟完整窗口。
          </p>
        </>
      ) : (
        <p>此窗口内没有命中或装填事件。请检查起手时间与命中延迟。</p>
      )}
    </section>
  )
}

import { useState, useRef, useEffect, useContext } from 'react'
import { BarChart3, ArrowRight, TimerReset } from 'lucide-react'
import { useApp, LinkBtn } from './ui'
import { Connection } from './Account'
import {
  type Cycle,
  type Mode,
  type Slot,
  type Source,
  type CycleReport,
  type Trait,
  orders,
  runCycle,
  dpsAt,
} from './cycleEngine'
import { cycleBoost, type LabPlan } from './labEngine'
import type { Item } from './core'
import './sequenceStudy.css'

const traits: Record<Trait, string> = {
  bait: '诱导推销',
  'bait+': '诱导推销 · 强化',
  fury: '聚焦狂怒',
  'fury+': '聚焦狂怒 · 强化',
  line: '火线',
  vorpal: '斩首武器',
}
const known: Record<number, Trait> = {
  3078487919: 'bait',
  3744057135: 'bait+',
  2402480669: 'fury+',
  2896038713: 'fury',
  1771339417: 'line',
  395388285: 'line',
  1546637391: 'vorpal',
  3418165135: 'vorpal',
}
const reload: Record<number, Partial<Source>> = {
  3300816228: { auto: 3.5 },
  3528046508: { auto: 3.3 },
  3400784728: { threshold: 3, refund: 1, precisionGap: 2, useReserve: false },
  573122728: { threshold: 3, refund: 1, precisionGap: 3, useReserve: false },
  1354429876: { threshold: 4, refund: 2, precisionGap: 2, useReserve: false },
  848860060: { threshold: 4, refund: 2, precisionGap: 3, useReserve: false },
}
function ammo(item?: Item): Source['ammo'] {
  return item?.tags.includes('主要弹药')
    ? 'primary'
    : item?.tags.includes('特殊弹药')
      ? 'special'
      : item?.tags.includes('重型弹药')
        ? 'heavy'
        : undefined
}
export function TraitEditor({
  s,
  slot,
  item,
  mode,
  patch,
}: {
  s: Source
  slot: Slot
  item?: Item
  mode: Mode
  patch: (arg: Partial<Source>) => void
}) {
  const { data } = useApp()
  const { state } = useContext(Connection)
  const current = state.profile?.items.find(
    (i) =>
      i.equipped &&
      i.characterId === state.profile?.characterId &&
      item &&
      (i.atlasId === item.id || 'a-' + i.hash === item.id),
  )
  const found = (current?.socketColumns || []).flatMap((col) =>
    col.plugs.filter((plug) => plug.active && (known[plug.hash] || reload[plug.hash])),
  )
  const plans = (data.plans as LabPlan[]).flatMap((p) => {
    const alt = p.cycles?.[mode]?.sources[slot]
    return alt?.item && alt.item === s.item && alt.observed > 0 ? [{ alt, name: p.name, id: p.id }] : []
  })
  return (
    <details className="simTrait">
      <summary>
        实测档案{mode === 'pve' ? '与自动词条' : ''}
        <span>{s.trait && mode === 'pve' ? traits[s.trait] : plans.length + ' 份同武器记录'}</span>
      </summary>
      {plans.length > 0 && (
        <div className="simSelect">
          {plans.map(({ id, alt, name }) => (
            <button
              className="btn"
              key={id}
              onClick={() =>
                patch({
                  observed: alt.observed,
                  crit: alt.crit,
                  samples: alt.samples,
                  factor: alt.factor,
                  rpm: alt.rpm,
                  magazine: alt.magazine,
                  reload: alt.reload,
                  calibration: alt.calibration,
                })
              }
            >
              带入「{name}」的实测值 · {alt.calibration || '未注明目标'}
            </button>
          ))}
        </div>
      )}
      <label>
        测试条件
        <input
          placeholder="目标、活动难度、距离与日期"
          maxLength={90}
          value={s.calibration || ''}
          onChange={(e) => patch({ calibration: e.target.value })}
        />
      </label>
      {mode === 'pve' && (
        <>
          {found.length > 0 && (
            <div className="simSelect">
              <small>当前角色同款已装备</small>
              {found.map((p) => (
                <button
                  key={p.hash}
                  className="btn"
                  onClick={() =>
                    patch(known[p.hash] ? { trait: known[p.hash], ammo: ammo(item) } : reload[p.hash])
                  }
                >
                  带入 {p.name}
                </button>
              ))}
            </div>
          )}
          <div className="simSelect">
            <label>
              直接命中特性
              <select
                aria-label="直接命中特性"
                value={s.trait || ''}
                onChange={(e) =>
                  patch({ trait: (e.target.value || undefined) as Trait, ammo: ammo(item) || s.ammo })
                }
              >
                <option value="">沿用手动增益</option>
                {Object.entries(traits).map(([k, n]) => (
                  <option key={k} value={k}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            {s.trait === 'line' && (
              <label>
                <input
                  type="checkbox"
                  checked={!!s.team}
                  onChange={(e) => patch({ team: e.target.checked })}
                />
                全程有两名队友在 15 米内 · 精准 +20%
              </label>
            )}
            {s.trait === 'vorpal' && (
              <>
                <label>
                  弹药
                  <select
                    aria-label="斩首弹药"
                    value={s.ammo || ''}
                    onChange={(e) => patch({ ammo: e.target.value as Source['ammo'] })}
                  >
                    <option value="">未选，不加成</option>
                    <option value="primary">主要 +20%</option>
                    <option value="special">特殊 +15%</option>
                    <option value="heavy">重型 +10%</option>
                  </select>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={!!s.boss}
                    onChange={(e) => patch({ boss: e.target.checked })}
                  />
                  精英首领、首领或载具
                </label>
              </>
            )}
            {s.trait?.startsWith('fury') && (
              <label>
                基础弹匣
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={s.baseMagazine || ''}
                  placeholder={String(s.magazine)}
                  onChange={(e) =>
                    patch({ baseMagazine: Math.min(1000, Math.max(0, Math.floor(Number(e.target.value)))) })
                  }
                />
              </label>
            )}
          </div>
          {s.trait?.startsWith('bait') && (
            <p>
              三把武器分别命中，连续伤害间隔不超过 7 秒。触发后下一击开始 +30%，持续{' '}
              {s.trait === 'bait' ? 10 : 11} 秒。
            </p>
          )}
          {s.trait?.startsWith('fury') && (
            <p>
              累计 {Math.ceil((s.baseMagazine || s.magazine) * 0.35)} 次精准后，后续直接命中 +25%，持续{' '}
              {s.trait === 'fury' ? 11 : 12} 秒。换弹或收枪重置计数。
            </p>
          )}
          <p>
            模拟所选条件，不核验掉落合法性。自动特性会替代手动「武器特性」，只计算直接命中。持续与爆炸伤害单独计。
            <LinkBtn url="https://www.d2clarity.com/">Clarity 实测来源</LinkBtn>
          </p>
        </>
      )}
    </details>
  )
}
type Result = { order: Cycle['order']; dps: number; burst: number }
const fmt = (x: number) => x.toLocaleString('zh-CN', { maximumFractionDigits: 1 })
export function SequenceStudy({
  cycle,
  p,
  mode,
  result,
  apply,
}: {
  cycle: Cycle
  p: LabPlan
  mode: Mode
  result: CycleReport
  apply: (order: Cycle['order']) => void
}) {
  const id = useRef(0)
  const [progress, tick] = useState(0)
  const [best, show] = useState<{ value: Result[]; checked: number; count: number; partial: boolean }>()
  const [metric, set] = useState<'dps' | 'burst'>('dps')
  useEffect(() => {
    tick(0)
    show(undefined)
    return () => {
      id.current++
    }
  }, [cycle, p, metric, mode])
  const burst = dpsAt(result, 5)
  async function check() {
    const run = ++id.current,
      rows = orders(cycle.order),
      scores: Result[] = []
    let events = 0,
      checked = 0
    const boost = cycleBoost(p)
    tick(1)
    for (const order of rows) {
      if (id.current !== run) return
      const r = runCycle({ ...cycle, order }, mode, boost)
      checked++
      if (!r.reason) scores.push({ order, dps: r.dps, burst: dpsAt(r, 5) })
      events += r.traces.length
      if (events > 350000) break
      if (checked % 5 === 0 || r.traces.length > 2500) {
        tick(checked)
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    }
    if (id.current !== run) return
    show({
      value: scores.sort((a, b) => b[metric] - a[metric]).slice(0, 3),
      checked,
      count: rows.length,
      partial: cycle.order.length > 5 || checked < rows.length || scores.length < checked,
    })
    tick(0)
  }
  return (
    <div className="sequenceStudy">
      <div className="simSelect">
        <strong>
          <BarChart3 size={16} /> 顺序对比
        </strong>
        <span>
          前 {Math.min(cycle.span, 5)} 秒 DPS {fmt(burst)}
        </span>
        <span>全程 {fmt(result.dps)}</span>
        {cycle.order.length > 1 && (
          <>
            <select
              aria-label="优化目标"
              value={metric}
              onChange={(e) => set(e.target.value as 'dps' | 'burst')}
            >
              <option value="dps">全程伤害优先</option>
              <option value="burst">起手爆发优先</option>
            </select>
            <button
              className="btn"
              onClick={() => {
                if (progress) {
                  id.current++
                  tick(0)
                } else void check()
              }}
            >
              <TimerReset size={14} />
              {progress ? '停止 · ' + progress : '比较动作顺序'}
            </button>
          </>
        )}
      </div>
      {best && (
        <>
          <p>
            {best.partial ? '部分排列，展示已算出的较高值' : '已比较全部不重复排列'} · {best.checked} /{' '}
            {best.count}。仅调整动作次序，保留每次的发数、弹药、技能和窗口参数。
          </p>
          {best.value.map((r, i) => (
            <button className="simPick" key={i} onClick={() => apply(r.order)}>
              <b>#{i + 1}</b>
              <span>{r.order.map((x) => x.slot + ' ×' + x.count).join(' → ')}</span>
              <strong>{fmt(r[metric])} DPS</strong>
              <ArrowRight size={14} />
            </button>
          ))}
        </>
      )}
    </div>
  )
}

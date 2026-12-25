import { useMemo, useState } from 'react'
import { ArrowRight, ChartNoAxesCombined, Crosshair, RotateCcw, Timer } from 'lucide-react'
import type { Item } from './core'
import { usePools } from './PerkPools'
import { weapons } from './ownedPlan'
import { LinkBtn } from './ui'
import {
  changeMod,
  continuous,
  effects,
  emptyMods,
  groups,
  labelOf,
  panel,
  percent,
  perkPresets,
  roundedDamage,
  simulate,
  type Effect,
  type LabPlan,
  type Report,
  type Rotation,
  type Timing,
  type Trigger,
} from './labEngine'

type Props = {
  p: LabPlan
  patch: (changes: Partial<LabPlan>) => void
  lookup: Map<string, Item>
  timeline: boolean
  changeTab: (tab: string) => void
}
const integer = (n: number) => roundedDamage(n).toLocaleString('zh-CN')
const rounded = (n: number, places = 3) => Number(n.toFixed(places))
const multiplier = (n: number) => '× ' + rounded(n, 5)
const perk = effects.find((e) => e.id === 'perk')!

type NumberProps = {
  label: string
  value: number | null
  set: (value: number) => void
  min?: number
  max?: number
  whole?: boolean
  placeholder?: string
  clear?: () => void
}
function NumberInput({ label, value, set, min = 0, max = 300, whole, placeholder, clear }: NumberProps) {
  return (
    <input
      type="number"
      aria-label={label}
      min={min}
      max={max}
      step={whole ? 1 : 'any'}
      value={value == null || (placeholder && !value) ? '' : value}
      placeholder={placeholder}
      onChange={(e) => {
        if (!e.target.value && clear) return clear()
        const v = Number(e.target.value)
        if (Number.isFinite(v)) set(Math.min(max, Math.max(min, whole ? Math.floor(v) : v)))
      }}
    />
  )
}
function Field(props: NumberProps) {
  return (
    <label>
      {props.label}
      <NumberInput {...props} />
    </label>
  )
}

function Headline({
  p,
  patch,
  report,
  next,
  timeline,
}: Pick<Props, 'p' | 'patch' | 'timeline'> & { report: Report; next: () => void }) {
  const { hit, mult, sim, reason, total, dps, shots } = report
  return (
    <>
      <div className="calc">
        <Field
          label="基础单发伤害"
          value={p.base}
          set={(base) => patch({ base })}
          max={1e9}
          placeholder="输入实测值"
        />
        <ArrowRight size={17} />
        <div>
          <small>首发命中 · {sim.delay} 秒</small>
          <h1>{p.base ? integer(hit) : '—'}</h1>
        </div>
        <div>
          <small>首发倍率</small>
          <b>{multiplier(mult)}</b>
        </div>
        <div>
          <small>{sim.span} 秒总伤害</small>
          <b>{reason ? '—' : integer(total)}</b>
        </div>
        <div>
          <small>窗口 DPS</small>
          <b>{reason ? '—' : integer(dps)}</b>
        </div>
        <button className="btn" onClick={next}>
          {timeline ? <Crosshair size={16} /> : <ChartNoAxesCombined size={16} />}
          {timeline ? '调整增益' : '输出时间轴'}
        </button>
      </div>
      <div className="labFormula">
        <span>
          {p.base ? p.base.toLocaleString('zh-CN', { maximumFractionDigits: 5 }) : '实测值'}{' '}
          {report.winners.map((r) => '× ' + rounded(1 + r.value / 100, 5)).join(' ') || '× 1'} ≈{' '}
          {p.base ? integer(hit) : '—'}
        </span>
        <span>
          {reason ||
            shots.length +
              ' 发 · 换弹 ' +
              report.reloads +
              ' 次 · ' +
              (report.dry ? '弹药耗尽' : sim.infinite ? '无限备弹' : '剩余 ' + report.remaining + ' 发')}
        </span>
      </div>
    </>
  )
}

function Schedule({
  report,
  setTiming,
}: {
  report: Report
  setTiming: (key: string, timing: Timing) => void
}) {
  const { rules, counts, shots, reason } = report
  return (
    <section className="labCard labSchedule">
      <h3>
        <Timer size={16} />
        触发与持续时间
      </h3>
      <p>
        默认从第 0
        秒起全程生效。按实战设置时间，持续留空表示到窗口结束，周期留空表示只触发一次。到期当刻的子弹不再享受加成。
      </p>
      {!rules.length && <small>在「增益模拟」里选择效果后，这里会列出每项的触发条件。</small>}
      {rules.map((r) => {
        const t = r.timing
        const change = (values: Partial<Timing>) => setTiming(r.id, { ...t, ...values })
        const count = counts[r.id]
        return (
          <div className="labTrigger" role="group" aria-label={labelOf(r) + '时序'} key={r.id}>
            <div>
              <strong>
                {labelOf(r)} +{r.value}%
              </strong>
              <small>
                {reason
                  ? '等待射击参数'
                  : '计入 ' + count.used + '/' + shots.length + ' 发 · 被覆盖 ' + count.hidden + ' 发'}
              </small>
              {!reason && (
                <div className="labMeter">
                  <i style={{ width: (100 * count.used) / shots.length + '%' }} />
                </div>
              )}
            </div>
            <label>
              触发方式
              <select
                value={t.trigger}
                aria-label={labelOf(r) + '触发方式'}
                onChange={(e) => change({ trigger: e.target.value as Trigger })}
              >
                <option value="clock">指定时间</option>
                <option value="afterShot">发射第 N 发后</option>
                <option value="reload">每次完成换弹</option>
                <option value="killReload">末发击杀后换弹</option>
              </select>
            </label>
            {t.trigger === 'clock' && (
              <Field label="开始（秒）" value={t.start} set={(start) => change({ start })} />
            )}
            {t.trigger === 'afterShot' && (
              <Field
                label="第几发后"
                value={t.after}
                min={1}
                max={15000}
                whole
                set={(after) => change({ after })}
              />
            )}
            <Field
              label="持续（秒）"
              value={t.duration}
              set={(duration) => change({ duration })}
              placeholder="至结束"
            />
            {t.trigger === 'clock' && (
              <Field
                label="周期（秒）"
                value={t.repeat}
                set={(repeat) => change({ repeat })}
                placeholder="单次"
              />
            )}
            {r.seconds && (
              <button className="link" onClick={() => change({ duration: r.seconds })}>
                参考 {r.seconds} 秒
              </button>
            )}
            <button
              className="icon"
              title={'重置' + labelOf(r) + '时间'}
              onClick={() => setTiming(r.id, continuous)}
            >
              <RotateCcw size={15} />
            </button>
            {t.trigger === 'killReload' && (
              <small className="warn labWide">
                假定每匣末发击杀且没有收枪。末发至新弹匣首发不超过 3.6 秒才触发，
                {report.sim.reload == null
                  ? '待填写换弹间隔'
                  : report.gap > 3.6
                    ? '当前间隔过长'
                    : '当前间隔符合'}
                。
              </small>
            )}
            {t.trigger === 'clock' && t.repeat > 0 && t.duration >= t.repeat && (
              <small className="warn labWide">持续时间覆盖整个周期，同一效果只计算一次。</small>
            )}
          </div>
        )
      })}
    </section>
  )
}

function PerkChooser({ p, report, choose }: { p: LabPlan; report: Report; choose: (hash: number) => void }) {
  const { sim } = report
  const pools = usePools(!!sim.weapon)
  const preset = perkPresets.find((item) => item.hash === sim.perkId)
  const edition = pools?.items[sim.weapon]?.[0]
  const has = (hash: number) =>
    edition?.groups.some((idx) => {
      const g = pools!.groups[idx]
      return g.base.includes(hash) || g.enhanced?.includes(hash)
    })
  return (
    <div className="labPerk">
      <select
        aria-label="武器特性预设"
        value={preset?.hash || ''}
        onChange={(e) => choose(Number(e.target.value))}
      >
        <option value="">手填武器特性</option>
        {perkPresets.map((pr) => (
          <option key={pr.hash} value={pr.hash}>
            {pr.name} · {pr.pct}% / {pr.duration} 秒{has(pr.hash) ? ' · 图鉴可选' : ''}
          </option>
        ))}
      </select>
      {preset && (
        <>
          <LinkBtn url={'https://www.light.gg/db/items/' + preset.hash + '/'}>实测依据</LinkBtn>
          <small className="labWide">
            {preset.trigger === 'afterShot'
              ? '假定另外两把武器已造成伤害，连续命中的间隔均在 7 秒内，本武器首发完成触发。仅计算本武器，首发无加成，到期后不自动重新触发。'
              : '假定每匣末发完成击杀，随后及时换弹。只算武器本体伤害，不计其他特性爆炸。'}
          </small>
          {sim.weapon && (
            <small className={edition && !has(preset.hash) ? 'warn labWide' : 'labWide'}>
              {!edition
                ? '图鉴版词条池待核对'
                : has(preset.hash)
                  ? '图鉴版可选此词条，实际持有版本需自行核对。'
                  : '关联武器的图鉴版词条池未找到此词条，当前仅作假设。'}
            </small>
          )}
        </>
      )}
      {!preset && percent(p, perk) > 0 && <small>当前使用手动数值与触发条件。</small>}
    </div>
  )
}

function Buffs({ p, report, patch }: Pick<Props, 'p' | 'patch'> & { report: Report }) {
  const { sim, covered, winners, bonus } = report
  function apply(e: Effect, value: number) {
    const timing = { ...sim.timing }
    if (!value) delete timing[e.id]
    patch({
      mods: changeMod(p, e, value),
      simulation: { ...sim, timing, perkId: e.id === 'perk' ? undefined : sim.perkId },
    })
  }
  function choose(hash: number) {
    const pr = perkPresets.find((item) => item.hash === hash)
    if (!pr) return apply(perk, 0)
    const timing = { ...sim.timing, perk: { ...continuous, trigger: pr.trigger, duration: pr.duration } }
    patch({ mods: changeMod(p, perk, pr.pct), simulation: { ...sim, timing, perkId: pr.hash } })
  }
  return (
    <>
      <div className="split wrap">
        <p>普通 PvE 武器命中。请录入同一目标、同一命中部位的无增益实测值。倍率按首发时刻显示。</p>
        <button
          className="link"
          onClick={() => patch({ mods: emptyMods(), simulation: { ...sim, perkId: undefined, timing: {} } })}
        >
          <RotateCcw size={14} />
          清空增益
        </button>
      </div>
      <div className="labBuffs">
        {groups.map((g, i) => (
          <section key={g.title} className="buff">
            <h3>
              {g.title}
              <small>{multiplier(bonus[i])}</small>
            </h3>
            <div className="workrow">
              {g.effects.map((e) => {
                const v = percent(p, e)
                const status = !v
                  ? ''
                  : covered.some((r) => r.id === e.id)
                    ? '被覆盖'
                    : !winners.some((r) => r.id === e.id)
                      ? '首发未生效'
                      : ''
                return e.pct ? (
                  <button
                    aria-pressed={!!v}
                    key={e.id}
                    className={'btn ' + (v ? 'selected' : '')}
                    onClick={() => apply(e, v ? 0 : e.pct!)}
                  >
                    <span>
                      {e.name} {e.pct}%
                    </span>
                    {status && <span className="labStatus">{status}</span>}
                  </button>
                ) : (
                  <label key={e.id}>
                    {e.name}
                    <NumberInput
                      value={v}
                      label={g.title === '活动修正' ? '独立乘区活动修正' : g.title + e.name}
                      placeholder="0"
                      max={500}
                      set={(n) => apply(e, n)}
                    />
                    %{status && <span className="labStatus">{status}</span>}
                  </label>
                )
              })}
            </div>
            {g.independent && <PerkChooser p={p} report={report} choose={choose} />}
            <p>{g.hint}</p>
          </section>
        ))}
      </div>
    </>
  )
}

function RotationInput({
  p,
  lookup,
  sim,
  change,
}: Pick<Props, 'p' | 'lookup'> & { sim: Rotation; change: (values: Partial<Rotation>) => void }) {
  const linked = lookup.get(sim.weapon)
  const choices = weapons.map((slot) => lookup.get(p.picks[slot])).filter((item): item is Item => !!item)
  const detached = linked && !choices.includes(linked)
  return (
    <section className="labCard">
      <div className="split wrap">
        <h3>
          <Crosshair size={16} />
          射击参数
        </h3>
        <select
          aria-label="带入图鉴面板"
          value={sim.weapon}
          onChange={(e) => {
            const item = lookup.get(e.target.value)
            if (!item) return change({ weapon: '' })
            change({ weapon: item.id, ...panel(item), infinite: item.tags.includes('主要弹药') })
          }}
        >
          <option value="">
            {choices.length ? '手填参数 · 可带入图鉴面板' : '手填参数 · 选好武器后可带入面板'}
          </option>
          {detached && <option value={linked.id}>已移出配装 · {linked.title}</option>}
          {choices.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title} · {item.tags[1]} · 带入面板
            </option>
          ))}
        </select>
      </div>
      {linked && (
        <p className={detached ? 'warn' : ''}>
          {linked.title} · {linked.tags.join(' / ')}。
          {detached
            ? '已移出当前配装，仍保留原测试参数。'
            : '仅带入图鉴中的射速、弹匣，主要弹药预选无限备弹。请核对实际武器、基础伤害与换弹时间。'}
        </p>
      )}
      <div className="labNumbers">
        <Field
          label="射速（发/分）"
          value={sim.rpm}
          set={(rpm) => change({ rpm })}
          max={3000}
          placeholder="实测或面板"
        />
        <Field
          label="弹匣容量（发）"
          value={sim.magazine}
          set={(magazine) => change({ magazine })}
          max={1000}
          whole
          placeholder="满匣"
        />
        <Field
          label="换弹间隔（秒）"
          value={sim.reload}
          set={(reload) => change({ reload })}
          clear={() => change({ reload: null })}
        />
        <Field label="输出窗口（秒）" value={sim.span} set={(span) => change({ span })} min={0.1} />
        <Field label="首发时间（秒）" value={sim.delay} set={(delay) => change({ delay })} />
        {!sim.infinite && (
          <Field
            label="额外备弹（发）"
            value={sim.reserve}
            set={(reserve) => change({ reserve })}
            max={100000}
            whole
          />
        )}
        <label className="labInfinite">
          <input
            type="checkbox"
            checked={sim.infinite}
            onChange={(e) => change({ infinite: e.target.checked })}
          />
          无限备弹
        </label>
      </div>
      <p>
        满匣起射，备弹不含首匣。换弹间隔从上一匣末发量到下一匣首发，最短按正常发射间隔计算。蓄力、点射等武器请换算实际平均射速。
      </p>
      <details open={sim.hp > 0 || sim.accuracy !== 100 || !!sim.precision || !!sim.critBase}>
        <summary>命中率、精确命中与目标生命值</summary>
        <div className="labNumbers">
          <Field
            label="命中率（%）"
            value={sim.accuracy}
            set={(accuracy) => change({ accuracy })}
            max={100}
          />
          <Field
            label="精确占命中（%）"
            value={sim.precision}
            set={(precision) => change({ precision })}
            max={100}
          />
          <Field
            label="精确基础伤害"
            value={sim.critBase}
            set={(critBase) => change({ critBase })}
            max={1e9}
            placeholder="精确实测值"
          />
          <Field
            label="目标生命值"
            value={sim.hp}
            set={(hp) => change({ hp })}
            max={1e12}
            placeholder="选填"
          />
        </div>
        <p>
          使用精确占比时，上方基础单发请填普通命中。命中率只影响期望伤害，触发事件按设定发生。生命值用于标记预计达标时间，模拟仍覆盖完整窗口。
        </p>
      </details>
    </section>
  )
}

function ShotChart({ report }: { report: Report }) {
  const [selection, select] = useState(0)
  const { shots, total, unbuffed, span, killTime, sim } = report
  const index = Math.min(shots.length - 1, selection)
  const shot = shots[index]
  const path = useMemo(
    () =>
      'M0 100 ' +
      shots
        .map(
          (s) =>
            'H' + rounded((100 * s.time) / span, 4) + ' V' + rounded(100 - (100 * s.total) / (total || 1), 4),
        )
        .join(' ') +
      ' H100',
    [shots, span, total],
  )
  if (report.reason) return <div className="labCard warn">{report.reason}</div>
  return (
    <section className="labCard labChart">
      <div className="split wrap">
        <h3>
          <ChartNoAxesCombined size={16} />
          累计期望伤害
        </h3>
        <strong>
          {integer(total)} · 较无增益 {unbuffed ? '+' + rounded((total / unbuffed - 1) * 100, 2) + '%' : '—'}
        </strong>
      </div>
      <div
        className="labGraph"
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          const time = ((e.clientX - box.left) * span) / box.width
          select(
            Math.max(
              0,
              shots.findLastIndex((s) => s.time <= time),
            ),
          )
        }}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <path className="labGraphFill" d={path + ' V100 Z'} />
          <path className="labGraphLine" vectorEffect="non-scaling-stroke" d={path} />
        </svg>
        <div className="labMarker" style={{ left: (100 * shot.time) / span + '%' }} />
        <i
          style={{ left: (100 * shot.time) / span + '%', bottom: (100 * shot.total) / (total || 1) + '%' }}
        />
      </div>
      <div className="split">
        <small>0 秒</small>
        <small>{span / 2} 秒</small>
        <small>{span} 秒</small>
      </div>
      <input
        type="range"
        aria-label="查看第几发"
        min={1}
        max={shots.length}
        value={index + 1}
        onChange={(e) => select(Number(e.target.value) - 1)}
      />
      <div className="labReport">
        <div>
          <small>
            第 {index + 1} / {shots.length} 发{shot.reload ? ' · 换弹后' : ''}
          </small>
          <strong>{rounded(shot.time)} 秒</strong>
        </div>
        <div>
          <small>该发倍率</small>
          <strong>{multiplier(shot.mult)}</strong>
        </div>
        <div>
          <small>该发期望</small>
          <strong>{integer(shot.damage)}</strong>
        </div>
        <div>
          <small>截至该发累计</small>
          <strong>{integer(shot.total)}</strong>
        </div>
        {sim.hp > 0 && (
          <div>
            <small>预计达到目标生命值</small>
            <strong>{killTime == null ? '窗口内未达到' : rounded(killTime) + ' 秒'}</strong>
          </div>
        )}
      </div>
      <p>
        {shot.effective.length
          ? '本发生效 · ' +
            report.rules
              .filter((r) => shot.effective.includes(r.id))
              .map((r) => labelOf(r) + ' +' + r.value + '%')
              .join(' · ')
          : '本发无增益'}
        。点击曲线或拖动滑块检查每一发。
      </p>
    </section>
  )
}

function References() {
  return (
    <details className="labCard labSources">
      <summary>计算方法与数据依据</summary>
      <p>
        首发按指定基础伤害命中一次。逐发期望等于命中率乘以普通和精确命中的加权平均值，再乘以当时生效的各组倍率。全程保留小数，展示时取整。总伤害除以完整输出窗口得到
        DPS，含起手延迟、换弹与弹尽后的空档。窗口结束瞬间不再开火。
      </p>
      <p>
        适用于单把武器对普通 PvE
        目标的等间隔攻击。选中的效果默认满足触发条件且全程有效，另设时序后按时序计算。活动适用性、激涌元素、护甲属性、装备实际词条和触发条件由你核对。未建模光等、勇士、PvP、特殊减益续时、换枪伤害、弹药返还、独立爆炸或持续伤害。
      </p>
      <div className="workrow">
        <LinkBtn url="https://www.bungie.net/7/en/News/article/48198">Bungie · 叠加与覆盖</LinkBtn>
        <LinkBtn url="https://www.bungie.net/7/en/News/article/twid-01-16-25">Bungie · 焕光调整</LinkBtn>
        <LinkBtn url="https://www.bungie.net/7/en/News/article/bringing_challenge_back">
          Bungie · 活动激涌与过载
        </LinkBtn>
        <LinkBtn url="https://hypernatrema.com/destiny/techs/damage-and-buff-stacking">
          激涌与减益 · 社区汇总
        </LinkBtn>
        <LinkBtn url="https://www.light.gg/db/items/1210807262/repulsor-force/">
          牵引器火炮 · 社区实测
        </LinkBtn>
        <LinkBtn url="https://www.light.gg/db/items/3492047640/empowering-rift/">强能裂痕 · 社区实测</LinkBtn>
      </div>
    </details>
  )
}

export function DamageLab({ p, patch, lookup, timeline, changeTab }: Props) {
  const report = useMemo(() => simulate(p), [p])
  const { sim } = report
  const change = (values: Partial<Rotation>) => patch({ simulation: { ...sim, ...values } })
  const setTiming = (id: string, timing: Timing) =>
    change({
      timing: { ...sim.timing, [id]: timing },
      perkId: id === 'perk' ? undefined : sim.perkId,
    })
  return (
    <div className="damageLab">
      <Headline
        p={p}
        patch={patch}
        report={report}
        timeline={timeline}
        next={() => changeTab(timeline ? '增益模拟' : '输出时间轴')}
      />
      {timeline ? (
        <>
          <RotationInput p={p} lookup={lookup} sim={sim} change={change} />
          <ShotChart report={report} />
        </>
      ) : (
        <Buffs p={p} patch={patch} report={report} />
      )}
      <Schedule report={report} setTiming={setTiming} />
      <References />
    </div>
  )
}

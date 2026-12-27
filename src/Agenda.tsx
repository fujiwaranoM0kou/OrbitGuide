import { useMemo, useState, useContext, useEffect } from 'react'
import {
  CalendarRange,
  Sunrise,
  Clock3,
  SlidersHorizontal,
  Pin,
  ChevronRight,
  Check,
  ChevronDown,
  Compass,
  ArrowUpRight,
  Search,
  PackageOpen,
} from 'lucide-react'
import { Connection } from './Account'
import { useApp } from './ui'
import {
  planDay,
  personalLookup,
  allowed,
  expansions,
  selectable,
  dayKey,
  type Settings,
  type Entry,
} from './agendaLogic'
import './agenda.css'
function useToday() {
  const { data, guides, shops, atlas } = useApp()
  const { state } = useContext(Connection)
  const [now, tick] = useState(() => Date.now())
  useEffect(() => {
    const h = window.setInterval(() => tick(Date.now()), 30000)
    return () => clearInterval(h)
  }, [])
  const ctx = useMemo(() => ({ data, guides, shops, atlas, state }), [data, shops, atlas, guides, state])
  return { ctx, now }
}
function usePlan() {
  const { ctx, now } = useToday()
  const rows = useMemo(() => planDay(ctx, now), [ctx, now])
  return { rows, now, state: ctx.state }
}
export function useLaunch() {
  const { open, nav, mini } = useApp()
  return (row: Entry) => {
    if (row.item) open(row.item, row.item.route ? undefined : row.target)
    else if (!mini && row.page) {
      if (row.id.startsWith('wish-')) location.hash = 'vault-goals'
      nav(row.page)
    }
  }
}
export function AgendaStrip() {
  const { rows, state } = usePlan()
  const { nav } = useApp()
  const next = rows.find((r) => !r.done)
  return (
    <button className="dayStrip" onClick={() => nav('journey')}>
      <i>
        <Sunrise size={22} />
      </i>
      <span className="dayLabel">
        今日计划<small>{state.cached ? '离线快照' : state.profile ? '角色与收藏' : '本机进度'}</small>
      </span>
      <span className="dayNext">
        <strong>{next?.title || '今天的计划已完成'}</strong>
        <small>{next?.reason || '在成长路线中查看记录'}</small>
      </span>
      <span className="dayCounter">
        {rows.filter((r) => r.done).length} / {rows.length}
      </span>
      <ChevronRight size={17} />
    </button>
  )
}
export function DailyPlan() {
  const { data, save } = useApp()
  const { rows, state, now } = usePlan()
  const launch = useLaunch()
  const [more, show] = useState(false)
  const [edit, settings] = useState(false)
  const [area, areaTo] = useState('全部')
  const cfg = data.agenda || {}
  const owned = state.profile?.versionsOwned
  const today = dayKey(now)
  const complete = cfg.day === today ? cfg.done || [] : []
  function update(diff: Settings) {
    return save('agenda', { ...cfg, ...diff })
  }
  const visible = rows.filter((v) => area === '全部' || v.area === area)
  const active = rows.filter((v) => !v.done).length
  return (
    <section className="dayPanel">
      <div className="dayHead">
        <CalendarRange size={19} />
        <h2>今日计划</h2>
        <small>
          {active} 项待办 · {state.cached ? '离线快照' : state.profile ? '角色与收藏' : '本机进度'}
        </small>
        <button aria-pressed={edit} className="btn" onClick={() => settings(!edit)}>
          <SlidersHorizontal size={14} />
          计划偏好
        </button>
      </div>
      {edit && (
        <div className="dayPrefs">
          <label>
            优先方向
            <select
              value={cfg.focus || ''}
              onChange={(e) => update({ focus: e.target.value as Settings['focus'] })}
            >
              <option value="">综合</option>
              {['剧情', '副本', '装备'].map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label>
            主线顺序
            <select value={cfg.order || ''} onChange={(e) => update({ order: e.target.value })}>
              <option value="">最近阅读优先</option>
              {selectable
                .filter((p) => p.category === '主线')
                .map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={!!cfg.ownedOnly}
              onChange={(e) => update({ ownedOnly: e.target.checked })}
            />
            只推荐已确认的活动
          </label>
          <small>
            根据 Bungie
            最近游玩平台的扩展记录与下方选择过滤路线。跨平台、单独购买的地牢钥匙和限免活动请手动核对。不会隐藏正在游玩的活动或任务清单。
          </small>
          <details>
            <summary>调整 DLC 与活动范围 · {owned == null ? '未读取扩展记录' : '已读取平台记录'}</summary>
            <div className="dayChoices">
              {selectable.map((p) => (
                <label key={p.key} title={expansions[p.key]?.[1] || p.category}>
                  <input
                    type="checkbox"
                    checked={allowed(p.key, cfg, owned)}
                    onChange={(e) => update({ access: { ...cfg.access, [p.key]: e.target.checked } })}
                  />
                  {p.name}
                </label>
              ))}
            </div>
            <button className="btn" onClick={() => update({ access: {} })}>
              清除手动选择
            </button>
          </details>
        </div>
      )}
      <div className="dayTabs">
        {['全部', ...new Set(rows.map((r) => r.area))].map((a) => (
          <button
            key={a}
            aria-pressed={area === a}
            onClick={() => {
              areaTo(a)
              show(false)
            }}
          >
            {a}
          </button>
        ))}
      </div>
      {visible.slice(0, more ? undefined : 3).map((r) => (
        <div className="dayRow" key={r.id} data-done={r.done}>
          <button
            className="dayCheck"
            aria-pressed={r.done}
            title={r.done ? '撤销今日完成' : '今日完成'}
            aria-label={(r.done ? '撤销今日完成 ' : '今日完成 ') + r.title}
            onClick={async (e) => {
              const button = e.currentTarget
              const group = button.closest('.dayPanel')
              const index = Array.from(group?.querySelectorAll('.dayCheck') || []).indexOf(button)
              const keyboard = e.detail === 0
              await update({
                day: today,
                done: r.done ? complete.filter((i) => i !== r.id) : [...complete, r.id],
              })
              if (keyboard)
                requestAnimationFrame(() => {
                  if (!button.isConnected && document.activeElement === document.body)
                    group?.querySelectorAll<HTMLButtonElement>('.dayCheck')[index]?.focus()
                })
            }}
          >
            {r.done && <Check size={13} />}
          </button>
          <button className="dayContent" onClick={() => launch(r)}>
            <span>
              {r.until ? <Clock3 size={13} /> : null}
              {r.area}
            </span>
            <span className="dayNext">
              <strong>{r.title}</strong>
              <small>{r.reason}</small>
            </span>
            <ChevronRight size={14} />
          </button>
          <button
            className="dayPin"
            aria-pressed={cfg.pin === r.id}
            title="置顶 / 取消置顶"
            onClick={() => update({ pin: cfg.pin === r.id ? '' : r.id })}
          >
            <Pin size={15} />
          </button>
        </div>
      ))}
      {!visible.length && <p>当前分类没有可显示的计划。</p>}
      <div className="dayFoot">
        <small>只记录今天的计划，午夜重置。游戏任务进度保持不变。</small>
        {visible.length > 3 && (
          <button onClick={() => show(!more)}>
            {more ? '收起' : '其余 ' + (visible.length - 3) + ' 项'}
            <ChevronDown size={13} />
          </button>
        )}
      </div>
    </section>
  )
}
export function usePersonalAnswers(raw: string) {
  const { ctx, now } = useToday()
  return useMemo(() => (raw ? personalLookup(raw, ctx, now) : undefined), [ctx, raw, now])
}
export function LocalAnswers({
  raw,
  ask,
  result,
}: {
  raw: string
  ask: (q: string) => void
  result: ReturnType<typeof personalLookup>
}) {
  const { mini } = useApp()
  const { state } = useContext(Connection)
  const launch = useLaunch()
  const [expanded, set] = useState('')
  if (!raw)
    return (
      <div className="dayExamples">
        <Compass size={14} />
        {(mini
          ? ['今天做什么', '我有哪些T5']
          : ['今天做什么', '什么快过期', '我有哪些T5', '我的配装还差什么', '我的催化进度']
        ).map((q) => (
          <button key={q} onClick={() => ask(q)}>
            {q}
          </button>
        ))}
      </div>
    )
  if (!result) return null
  const count = expanded === raw ? 30 : mini ? 2 : 4
  return (
    <section className="dayPanel dayAnswer">
      <div className="dayHead">
        <PackageOpen size={16} />
        <h2>{result.title}</h2>
        <small>{state.cached ? '离线库存' : '本机检索'}</small>
      </div>
      {result.rows.slice(0, count).map((r, i) => (
        <button key={r.id + i} className="dayContent" disabled={!r.item && mini} onClick={() => launch(r)}>
          <Search size={13} />
          <span className="dayNext">
            <strong>{r.title}</strong>
            <small>{r.reason}</small>
          </span>
          {(!mini || r.item) && <ArrowUpRight size={14} />}
        </button>
      ))}
      {result.note && <small>{result.note}</small>}
      {result.rows.length > (mini ? 2 : 4) && (
        <button className="dayMore" onClick={() => set(expanded === raw ? '' : raw)}>
          {expanded === raw ? '收起' : '显示前 ' + Math.min(30, result.rows.length) + ' 项'}
        </button>
      )}
    </section>
  )
}

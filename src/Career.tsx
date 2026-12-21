import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  FileText,
  Globe2,
  Layers3,
  LoaderCircle,
  RefreshCw,
  Search,
  Shield,
  Trophy,
  UsersRound,
  Waypoints,
} from 'lucide-react'
import { findGuide, norm, rpc } from './core'
import type { Profile, HistoryEntry } from './guardianTypes'
import { Empty, useApp } from './ui'
import './career.css'

type Props = { profile: Profile; history: HistoryEntry[] }
type Metrics = [string, string][]
type ResultRow = {
  title: string
  subtitle?: string
  stats: Metrics
  mine?: boolean
  atlasId?: string
  topic?: string
  children?: ResultRow[]
  rank?: number
}
type Block = {
  title: string
  subtitle?: string
  stats: Metrics
  rows: ResultRow[]
  clanId?: string
}
type Payload = { blocks: Block[] }
type Query = { action: string; arg?: string; subject?: string }
type State = { query: Query; payload?: Payload; error?: string }
const choices = [
  ['character', '角色生涯', BarChart3, '按活动类型查看当前角色的累计数据。'],
  ['account', '账号总览', UsersRound, '查看全账号累计成绩与角色分布。'],
  ['daily', '最近两周', CalendarDays, '按 UTC 日期查看最近 14 天。只列出 Bungie 返回的游玩日。'],
  ['weapons', '武器记录', Crosshair, '按击杀数排列 Bungie 单独统计的特定武器，含异域武器。'],
  ['activities', '关卡记录', Waypoints, '按具体关卡及难度统计参加记录，优先展示完成次数较多的活动。'],
  ['report', '赛后战报', FileText, '从当前角色的近期活动中选择一场，查看成员表现和武器明细。'],
  ['item', '单件装备', Layers3, '直接查询一件物品的当前属性、可替换插槽和追踪目标。'],
  ['clan', '公会', Shield, '查看公会成员信息。可继续查询周常奖励与公会活动汇总。'],
  ['linked', '关联平台', Globe2, '查看当前账号允许公开的关联平台及跨平台存档状态。'],
] as const
const extra: Record<string, { title: string; note: string }> = {
  weekly: {
    title: '公会周奖',
    note: '仅显示公会是否达成条件。此接口不提供个人是否领取的状态。',
  },
  clanStats: {
    title: '公会战绩',
    note: 'Bungie 预览接口，支持的活动类型和统计字段可能变化。',
  },
}
const pageSize = 10

function MetricsGrid({ fields, compact = false }: { fields: Metrics; compact?: boolean }) {
  if (!fields.length) return null
  return (
    <dl className={'career-metrics' + (compact ? ' compact' : '')}>
      {fields.map(([k, v], i) => (
        <div key={i}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  )
}
function LayoutStats({ fields }: { fields: Metrics }) {
  const [expanded, set] = useState(false)
  return (
    <>
      <MetricsGrid fields={expanded ? fields : fields.slice(0, 8)} />
      {fields.length > 8 && (
        <button className="career-expand" aria-expanded={expanded} onClick={() => set(!expanded)}>
          {expanded ? '收起指标' : '另有 ' + (fields.length - 8) + ' 项指标'}
          <ChevronDown size={15} />
        </button>
      )}
    </>
  )
}

function ReportRow({ row, max }: { row: ResultRow; max: number }) {
  const { atlas, open, guides, data } = useApp()
  const match = row.atlasId
    ? atlas.find((i) => i.id === row.atlasId)
    : findGuide(guides, row.topic, data.tiers)
  const targetLabel = row.topic ? '查看关卡攻略' : '打开图鉴'
  const hasMore = row.stats.length > 4 || !!row.children?.length
  const [expand, set] = useState(false)
  const bar = row.rank && max > 0 && row.rank > 0 ? Math.min(100, (row.rank / max) * 100) : 0
  return (
    <li className={'career-row' + (row.mine ? ' mine' : '')}>
      <div className="career-rowtop">
        <div className="career-ident">
          <strong>
            {row.title}
            {row.mine && <em>我</em>}
          </strong>
          {row.subtitle && <small>{row.subtitle}</small>}
          {bar > 0 && (
            <div className="career-track" aria-hidden="true">
              <div style={{ width: bar + '%' }} />
            </div>
          )}
        </div>
        <MetricsGrid fields={row.stats.slice(0, 4)} compact />
        {match && (
          <button
            className="icon"
            aria-label={targetLabel + ' ' + row.title}
            title={targetLabel}
            onClick={() => open(match)}
          >
            <BookOpen size={16} />
          </button>
        )}
        {hasMore && (
          <button className="career-expand" aria-expanded={expand} onClick={() => set(!expand)}>
            {expand ? '收起' : '展开'}
            <ChevronDown size={15} />
          </button>
        )}
      </div>
      {expand && (
        <div className="career-rowmore enter">
          <MetricsGrid fields={row.stats.slice(4)} compact />
          {row.children?.map((weapon, i) => (
            <div className="career-weapon" key={i}>
              <strong>{weapon.title}</strong>
              <MetricsGrid fields={weapon.stats} compact />
            </div>
          ))}
        </div>
      )}
    </li>
  )
}

function Section({ section, run }: { section: Block; run: (q: Query) => void }) {
  const [term, text] = useState('')
  const [page, go] = useState(0)
  const results = useMemo(() => {
    const q = norm(term)
    return q
      ? section.rows.filter((row) => norm(row.title + ' ' + (row.subtitle || '')).includes(q))
      : section.rows
  }, [term, section])
  const max = section.rows.reduce((n, r) => Math.max(n, r.rank || 0), 0)
  const pages = Math.ceil(results.length / pageSize)
  return (
    <article className="career-card">
      <div className="career-caption">
        <div>
          <h3>{section.title}</h3>
          {section.subtitle && <small>{section.subtitle}</small>}
        </div>
        {section.rows.length > pageSize && (
          <label className="input">
            <Search size={14} />
            <input
              aria-label="在当前记录中筛选"
              placeholder="筛选记录"
              value={term}
              onChange={(e) => {
                text(e.target.value)
                go(0)
              }}
            />
          </label>
        )}
      </div>
      <LayoutStats fields={section.stats} />
      {section.clanId && (
        <div className="career-clan">
          <button
            className="btn"
            onClick={() =>
              run({
                action: 'weekly',
                arg: section.clanId,
                subject: section.title,
              })
            }
          >
            <Trophy size={15} />
            公会周奖
            <ArrowRight size={15} />
          </button>
          <button
            className="btn"
            onClick={() =>
              run({
                action: 'clanStats',
                arg: section.clanId,
                subject: section.title,
              })
            }
          >
            <BarChart3 size={15} />
            活动汇总
            <ArrowRight size={15} />
          </button>
        </div>
      )}
      {section.rows.length > 0 && (
        <>
          <ul className="career-results">
            {results.slice(page * pageSize, (page + 1) * pageSize).map((row, i) => (
              <ReportRow key={page + '-' + term + '-' + i} row={row} max={max} />
            ))}
          </ul>
          {pages > 1 && (
            <div className="career-pages">
              <button
                className="icon"
                disabled={page === 0}
                onClick={() => go(page - 1)}
                aria-label="上一页"
              >
                <ChevronLeft size={16} />
              </button>
              <small>
                {page + 1} / {pages} 页 · {results.length} 条
              </small>
              <button
                className="icon"
                disabled={page + 1 >= pages}
                onClick={() => go(page + 1)}
                aria-label="下一页"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}
          {results.length === 0 && <small>没有匹配的记录，请调整筛选词。</small>}
        </>
      )}
    </article>
  )
}

function Results({ data, run, action }: { data: Payload; run: (q: Query) => void; action: string }) {
  const [idx, select] = useState(0)
  const choose =
    ['character', 'account', 'daily', 'clanStats'].includes(action) && data.blocks.length > 1
  if (!data.blocks.length)
    return (
      <Empty>
        {action === 'clan'
          ? '当前账号没有可见的公会。'
          : action === 'linked'
            ? 'Bungie 没有返回可见的关联档案。'
            : '本次查询没有可显示的记录。'}
      </Empty>
    )
  return (
    <div className="career-blocks enter">
      {choose && (
        <div className="chips">
          {data.blocks.map((b, i) => (
            <button key={i} className={i === idx ? 'active' : ''} onClick={() => select(i)}>
              {b.title}
            </button>
          ))}
        </div>
      )}
      {data.blocks.map((b, i) => (!choose || i === idx) && <Section key={i} section={b} run={run} />)}
    </div>
  )
}

function playedAt(value: string) {
  const dt = new Date(value)
  return Number.isFinite(dt.getTime())
    ? dt.toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : ''
}
function Picker({
  profile,
  history,
  kind,
  run,
  disabled,
}: { kind: string; run: (q: Query) => void; disabled: boolean } & Props) {
  const isItem = kind === 'item'
  const [term, text] = useState('')
  const [id, select] = useState('')
  const choices = useMemo(() => {
    if (!isItem)
      return history.flatMap((row) =>
        row.instanceId
          ? [
              {
                id: row.instanceId,
                label: [playedAt(row.playedAt), row.name, row.mode].filter(Boolean).join(' · '),
              },
            ]
          : [],
      )
    return profile.items.flatMap((item) => {
      if (!item.instanceId) return []
      const owner = profile.characters.find((c) => c.id === item.characterId)
      const ident = [
        item.name,
        owner?.role,
        item.location,
        item.light != null ? '光等 ' + item.light : '',
        item.instanceId.slice(-5),
      ]
        .filter(Boolean)
        .join(' · ')
      return [{ id: item.instanceId, label: ident }]
    })
  }, [profile, history, isItem])
  const filtered = useMemo(
    () => choices.filter((c) => norm(c.label).includes(norm(term))),
    [choices, term],
  )
  const focus = filtered.find((c) => c.id === id) || filtered[0]
  if (!choices.length)
    return (
      <Empty>
        {isItem ? '当前档案中没有可查询的物品实例。' : '没有带场次编号的近期活动，请稍后刷新档案。'}
      </Empty>
    )
  return (
    <div className="career-picker">
      {isItem && (
        <label className="input">
          <Search size={14} />
          <input
            placeholder="名称、位置或编号尾数"
            aria-label="筛选账号物品"
            value={term}
            onChange={(e) => {
              text(e.target.value)
              select('')
            }}
          />
        </label>
      )}
      {focus ? (
        <select
          aria-label={isItem ? '选择物品实例' : '选择活动场次'}
          value={focus.id}
          onChange={(e) => select(e.target.value)}
        >
          {filtered.map((c) => (
            <option value={c.id} key={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      ) : (
        <small>没有匹配的物品</small>
      )}
      <button
        className="btn"
        disabled={!focus || disabled}
        onClick={() => focus && run({ action: kind, arg: focus.id, subject: focus.label })}
      >
        读取{isItem ? '实例' : '战报'}
        <ArrowRight size={15} />
      </button>
    </div>
  )
}

function CareerContent(props: Props) {
  const [query, run] = useState<Query>({ action: 'character' })
  const [response, store] = useState<State>()
  const { action, arg } = query
  const detail = extra[action]
  const tab = detail ? 'clan' : action
  const selected = choices.find(([key]) => key === tab)!
  const Glyph = selected[2]
  const requested = (action !== 'report' && action !== 'item') || !!arg
  const waiting = requested && response?.query !== query
  useEffect(() => {
    if (!requested) return
    let active = true
    const request = async () => {
      try {
        const result = await rpc('career', { action, arg: arg || '' })
        if (!active) return
        if (Array.isArray(result?.data?.blocks) && !result.error) store({ query, payload: result.data })
        else store({ query, error: result?.error || '没有收到有效的生涯数据。' })
      } catch {
        if (active) store({ query, error: '无法读取生涯数据，请检查连接后重试。' })
      }
    }
    // Debounce quick tab changes. A stale request never replaces the active view.
    const timeout = window.setTimeout(request, 150)
    return () => {
      active = false
      window.clearTimeout(timeout)
    }
  }, [action, arg, requested, query])
  return (
    <div className="career-area">
      <div className="career-nav" role="navigation" aria-label="生涯与战报分类">
        {choices.map(([key, label, G]) => (
          <button
            key={key}
            aria-pressed={key === tab}
            onClick={() => {
              if (key !== tab || detail) run({ action: key })
            }}
          >
            <G size={16} />
            {label}
          </button>
        ))}
      </div>
      <div className="career-detail" aria-busy={waiting}>
        <div className="career-heading">
          <div>
            <h2>
              <Glyph />
              {detail?.title || selected[1]}
            </h2>
            <small>{detail?.note || selected[3]}</small>
          </div>
          {requested && (
            <button
              className="icon"
              disabled={waiting}
              title="重新查询"
              aria-label="重新查询"
              onClick={() => run({ ...query })}
            >
              <RefreshCw size={16} />
            </button>
          )}
        </div>
        {detail && (
          <button className="career-expand" onClick={() => run({ action: 'clan' })}>
            <ChevronLeft size={16} />
            返回公会
          </button>
        )}
        {(action === 'report' || action === 'item') && (
          <Picker key={action} kind={action} {...props} run={run} disabled={waiting} />
        )}
        {query.subject && <small className="career-context">查询对象　{query.subject}</small>}
        {waiting && (
          <div role="status" className="career-loading">
            <LoaderCircle size={20} />从 Bungie 读取数据…
          </div>
        )}
        {response?.query === query && response.error && (
          <div className="gd-warning" role="alert">
            {response.error}
          </div>
        )}
        {response?.query === query && response.payload && (
          <Results data={response.payload} action={action} run={run} />
        )}
      </div>
    </div>
  )
}

export function Career(props: Props) {
  return <CareerContent key={props.profile.characterId} {...props} />
}

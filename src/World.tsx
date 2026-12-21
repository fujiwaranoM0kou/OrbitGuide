import { useEffect, useState } from 'react'
import {
  ArrowUpRight,
  Bell,
  BookOpen,
  CalendarRange,
  ChevronDown,
  CircleCheck,
  Database,
  Globe2,
  LoaderCircle,
  Newspaper,
  RefreshCw,
  Search,
  Store,
  TriangleAlert,
} from 'lucide-react'
import { external, findGuide, norm, rpc } from './core'
import { Cover, Empty, Title, useApp } from './ui'
import './world.css'

const tabs = [
  ['settings', '赛季与版本', Database],
  ['milestones', '活动轮换', CalendarRange],
  ['vendors', '公共商店', Store],
  ['news', '官方资讯', Newspaper],
  ['alerts', '服务公告', Bell],
] as const
type Tab = (typeof tabs)[number][0]
type Task = Tab | 'manifest' | 'season' | 'modifier' | 'objective' | 'vendor' | 'milestone' | 'content'
type Goods = {
  hash: number
  name: string
  type: string
  tier: string
  icon?: string
  atlasId?: string
  quantity?: number
  cost?: string
  end?: string
}
type Entry = {
  hash: number
  title: string
  start: string
  end: string
  quests: Goods[]
  vendors: string[]
  items: Goods[]
  activities: {
    hash: number
    name: string
    mode?: string
    guideId?: string
    modifiers: number[]
    objectives: number[]
  }[]
}
type Feed = {
  title?: string
  summary: string
  image?: string
  url: string
  level?: number
  time: string
}
type Result = {
  retrieved: string
  version?: string
  snapshot?: string
  remote?: string
  components?: number
  season?: number
  seasonName?: string
  passName?: string
  artifactName?: string
  pass?: number
  artifact?: number
  past?: number
  rows?: Entry[] | Feed[]
  title?: string
  summary?: string
  start?: string
  end?: string
  about?: string
  tips?: string[]
  status?: string
  groups?: { title: string; items: Goods[] }[]
}

function stamp(s?: string) {
  if (!s || !Number.isFinite(Date.parse(s))) return ''
  return new Date(s).toLocaleString('zh-CN', {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

function useRead(action: Task, arg?: number) {
  const [response, setResponse] = useState<{ data?: Result; error?: string }>({})
  useEffect(() => {
    let active = true
    setResponse({})
    rpc('world', { action, arg: arg === undefined ? undefined : String(arg) })
      .then((value) => {
        if (active)
          setResponse(
            value?.data || value?.error ? value : { error: '请通过星轨桌面应用访问 Bungie 服务。' },
          )
      })
      .catch(() => {
        if (active) setResponse({ error: '暂时未收到 Bungie 回复，请稍后重试。' })
      })
    return () => {
      active = false
    }
  }, [action, arg])
  return response
}

function Pending({ error }: { error?: string }) {
  const { nav } = useApp()
  return (
    <div className={'wg-notice' + (error ? ' wg-error' : '')} role="status">
      {error ? <TriangleAlert size={17} /> : <LoaderCircle size={17} className="wg-spin" />}
      <span>{error || '正在读取 Bungie 官方数据…'}</span>
      {error && /配置|Key|密钥/i.test(error) && (
        <button className="link" onClick={() => nav('guardian')}>
          前往配置
          <ArrowUpRight size={14} />
        </button>
      )}
    </div>
  )
}

function ItemList({ items }: { items: Goods[] }) {
  const { atlas, open } = useApp()
  return (
    <div className="wg-items">
      {items.map((item, i) => {
        const found = item.atlasId ? atlas.find((t) => t.id === item.atlasId) : undefined
        return (
          <button key={i} disabled={!found} onClick={() => found && open(found)}>
            {item.icon && (
              <img
                src={item.icon}
                alt=""
                loading="lazy"
                onError={(e) => {
                  e.currentTarget.hidden = true
                }}
              />
            )}
            <span>
              <strong>
                {item.name}
                {item.quantity && item.quantity > 1 ? ' ×' + item.quantity : ''}
              </strong>
              <small>
                {[item.tier, item.type, item.cost, item.end && stamp(item.end) + ' 换期']
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </span>
            {found && <ArrowUpRight size={15} />}
          </button>
        )
      })}
    </div>
  )
}

function Lookup({ action, id }: { action: Task; id: number }) {
  const { data, error } = useRead(action, id)
  if (!data) return <Pending error={error} />
  const { title, summary, start, end, about, status, tips, groups } = data
  if (!title && !summary && !start && !end && !about && !status && !tips?.length && !groups?.length)
    return <small className="wg-nodata">Bungie 未提供这条记录的补充说明。</small>
  return (
    <div className="wg-lookup enter">
      {title && <strong>{title}</strong>}
      {action === 'season' && data.season && <small>第 {data.season} 赛季</small>}
      {(start || end) && <small>{[stamp(start), stamp(end)].filter(Boolean).join(' – ')}</small>}
      {action === 'season' && end && new Date(end).getFullYear() >= 2099 && (
        <small>这是资料库的远期占位时间，实际结束日请以官方公告为准。</small>
      )}
      {(summary || about) && <p>{summary || about}</p>}
      {status && <p>{status}</p>}
      {tips?.map((tip, i) => (
        <p key={i}>· {tip}</p>
      ))}
      {groups?.map((g, i) => (
        <div key={i}>
          <strong>{g.title}</strong>
          <ItemList items={g.items} />
        </div>
      ))}
    </div>
  )
}

function More({ action, id, label }: { action: Task; id: number; label: string }) {
  const [shown, show] = useState(false)
  return (
    <div className="wg-more">
      <button className="link" onClick={() => show(!shown)} aria-expanded={shown}>
        {label}
        <ChevronDown size={14} />
      </button>
      {shown && <Lookup action={action} id={id} />}
    </div>
  )
}

function Versions() {
  const setup = useRead('settings')
  const manifest = useRead('manifest')
  const s = setup.data,
    m = manifest.data
  const match = m?.remote && m?.snapshot ? m.remote === m.snapshot : null
  return (
    <div className="wg-versions">
      <div className="wg-season">
        <Cover n="weekly" />
        <div className="wg-kicker">
          <Globe2 size={16} />
          BUNGIE · DESTINY 2
        </div>
        <h2>当前赛季</h2>
        {!s ? (
          <Pending error={setup.error} />
        ) : s.season ? (
          <>
            <span className="wg-number" title={'#' + s.season}>
              {s.seasonName || '#' + s.season}
            </span>
            <small className="wg-read">
              {stamp(s.retrieved)} 读取 · {s.seasonName ? '#' + s.season : '赛季编号'}
            </small>
            <More action="season" id={s.season} label="查询官方赛季详情" />
            <div className="wg-values">
              {s.pass && (
                <span title={'#' + s.pass}>
                  赛季通票 <b>{s.passName || '#' + s.pass}</b>
                </span>
              )}
              {s.artifact && (
                <span title={'#' + s.artifact}>
                  赛季神器 <b>{s.artifactName || '#' + s.artifact}</b>
                </span>
              )}
              {s.past != null && (
                <span>
                  往期赛季 <b>{s.past} 个</b>
                </span>
              )}
            </div>
          </>
        ) : (
          <p>核心设置没有提供当前赛季。</p>
        )}
      </div>
      <div className="wg-sheet">
        <h2>
          <Database />
          中文资料库
        </h2>
        {!m ? (
          <Pending error={manifest.error} />
        ) : (
          <>
            <div className="wg-check" data-match={match}>
              {match ? <CircleCheck size={18} /> : <TriangleAlert size={18} />}
              {match === null
                ? '无法比对版本'
                : match
                  ? '本地物品索引与官方版本一致'
                  : '物品索引版本有差异，部分名称可能已变化'}
            </div>
            <dl>
              <dt>官方版本</dt>
              <dd>{m.version || '未提供'}</dd>
              <dt>官方中文分表</dt>
              <dd>{m.components ? m.components + ' 类' : '未提供'}</dd>
              <dt>官方物品索引</dt>
              <dd>{m.remote || '未提供'}</dd>
              <dt>本地物品索引</dt>
              <dd>{m.snapshot || '未提供'}</dd>
            </dl>
            <small>核对时间 {stamp(m.retrieved)} · 仅检查版本，不会替换已安装的图鉴。</small>
          </>
        )}
      </div>
    </div>
  )
}

function RecordGroup({ entry, shop }: { entry: Entry; shop: boolean }) {
  const [expanded, setExpanded] = useState(false)
  const { guides, open, data } = useApp()
  const label = shop
    ? entry.items.length + ' 件商品'
    : [
        entry.activities.length ? entry.activities.length + ' 项活动' : '',
        entry.quests.length ? entry.quests.length + ' 个任务' : '',
        ...entry.vendors,
      ]
        .filter(Boolean)
        .join(' · ')
  return (
    <section className="wg-group">
      <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)} className="wg-row">
        {shop ? <Store size={18} /> : <CalendarRange size={18} />}
        <span>
          <strong>{entry.title}</strong>
          {label && <small>{label}</small>}
        </span>
        {entry.end && (
          <small>
            {stamp(entry.end)} {shop ? '换期' : '结束'}
          </small>
        )}
        <ChevronDown size={17} />
      </button>
      {expanded && (
        <div className="wg-inner enter">
          {shop ? (
            <>
              <More action="vendor" id={entry.hash} label="查询官方商人说明" />
              <ItemList items={entry.items} />
            </>
          ) : (
            <>
              {entry.start && <small>开始于 {stamp(entry.start)}</small>}
              {entry.title.startsWith('里程碑 #') && (
                <More action="milestone" id={entry.hash} label="查询官方名称" />
              )}
              {entry.activities.map((a) => {
                const guide = findGuide(guides, a.guideId, data.tiers)
                return (
                  <div className="wg-activity" key={a.hash}>
                    <div>
                      <span>{a.name}</span>
                      {a.mode && <small>{a.mode}</small>}
                      {guide && (
                        <button className="link" onClick={() => open(guide)}>
                          <BookOpen size={15} />
                          看攻略
                        </button>
                      )}
                    </div>
                    {a.modifiers.map((id, i) => (
                      <More key={'m' + id} action="modifier" id={id} label={'活动修正 ' + (i + 1)} />
                    ))}
                    {a.objectives.map((id, i) => (
                      <More key={'o' + id} action="objective" id={id} label={'挑战目标 ' + (i + 1)} />
                    ))}
                  </div>
                )
              })}
              <ItemList items={entry.quests} />
              <More action="content" id={entry.hash} label="查看官方提示和关联物品" />
            </>
          )}
        </div>
      )}
    </section>
  )
}

const notes: Record<Exclude<Tab, 'settings'>, string> = {
  milestones: '查看官方当前公布的活动。展开后可查修正、挑战与关联攻略。这里不显示个人完成度。',
  vendors: 'Bungie 公共接口仍在预览，仅展示公开销售条目。购买资格和角色专属货架请到「商店轮换」查看。',
  news: '来自 Bungie 新闻源，可能包含其他游戏的官方消息。',
  alerts: 'Bungie 全局服务公告。没有公告时，仍请以游戏内的连接状态为准。',
}

function Listing({ action }: { action: Exclude<Tab, 'settings'> }) {
  const { data, error } = useRead(action)
  const [search, query] = useState('')
  const [page, show] = useState(16)
  const rows = data?.rows || []
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    if (action !== 'vendors' && action !== 'milestones') return
    const timer = window.setInterval(() => tick(Date.now()), 15000)
    return () => window.clearInterval(timer)
  }, [action])
  const term = norm(search)
  const active = (rows as Entry[])
    .filter((row) => !row.end || Date.parse(row.end) > now)
    .map((row) =>
      action === 'vendors'
        ? { ...row, items: row.items.filter((item) => !item.end || Date.parse(item.end) > now) }
        : row,
    )
    .filter((row) => action !== 'vendors' || row.items.length > 0)
  const groups = active.filter(
    (r) =>
      !term ||
      norm(
        [
          r.title,
          ...(r.items || []).map((i) => i.name),
          ...(r.activities || []).map((a) => a.name),
          ...(r.quests || []).map((q) => q.name),
        ].join(' '),
      ).includes(term),
  )
  return (
    <>
      <div className="wg-hint">
        <p>{notes[action]}</p>
        {data && <small>{stamp(data.retrieved)} 更新</small>}
      </div>
      {!data ? (
        <Pending error={error} />
      ) : !rows.length ? (
        <Empty>本次官方接口未返回可显示的{action === 'vendors' ? '公共商品' : '内容'}。</Empty>
      ) : action === 'vendors' || action === 'milestones' ? (
        <div className="wg-stack">
          <label className="wg-filter">
            <Search size={17} />
            <input
              value={search}
              placeholder={action === 'vendors' ? '搜索商人或商品' : '搜索里程碑、任务或活动'}
              onChange={(e) => {
                query(e.target.value)
                show(16)
              }}
            />
            <small>{groups.length} 组</small>
          </label>
          {groups.slice(0, page).map((r) => (
            <RecordGroup entry={r} shop={action === 'vendors'} key={r.hash} />
          ))}
          {!groups.length && (
            <Empty>{active.length ? '没有匹配的记录。' : '这一期已结束，请刷新查看新一期。'}</Empty>
          )}
          {groups.length > page && (
            <button className="btn" onClick={() => show(page + 16)}>
              加载更多
            </button>
          )}
        </div>
      ) : (
        <div className="wg-stack">
          {(rows as Feed[]).map((r, i) => (
            <article key={i} className="wg-article" data-level={r.level}>
              {r.image && (
                <img
                  src={r.image}
                  alt=""
                  loading="lazy"
                  onError={(e) => {
                    e.currentTarget.hidden = true
                  }}
                />
              )}
              <div>
                {r.time && <small>{stamp(r.time)}</small>}
                {r.title && <h3>{r.title}</h3>}
                {r.summary && <p>{r.summary}</p>}
                {r.url && (
                  <button className="link" onClick={() => external(r.url)}>
                    查看官方原文 <ArrowUpRight size={15} />
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </>
  )
}

export function World() {
  const [tab, choose] = useState<Tab>('settings')
  const [rev, refresh] = useState(0)
  return (
    <div className="wg-world">
      <Title page="世界动态" description="Bungie 官方公开信息 · 按需读取，无需登录角色">
        <button className="btn" onClick={() => refresh(rev + 1)}>
          <RefreshCw size={15} />
          刷新当前页
        </button>
      </Title>
      <div className="wg-tabs">
        {tabs.map(([k, title, G]) => (
          <button aria-pressed={k === tab} key={k} onClick={() => choose(k)}>
            <G size={16} />
            {title}
          </button>
        ))}
      </div>
      <div key={tab + rev} className="enter">
        {tab === 'settings' ? <Versions /> : <Listing action={tab} />}
      </div>
    </div>
  )
}

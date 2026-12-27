import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  ChevronDown,
  CirclePlay,
  FileText,
  ListFilter,
  LoaderCircle,
  MonitorPlay,
  Radio,
  Route,
  Search,
  Sparkles,
  SquarePen,
  X,
} from 'lucide-react'
import { Connection } from './Account'
import { ActivityScope, useActivityScope } from './ActivityScope'
import { type Item, category, external, rpc } from './core'
import { artUrl, book, card, label, position } from './routeIndex'
import {
  currentActivity,
  activityLocation,
  guideFormat,
  lookupGuides,
  recommendGuides,
  type GuideHit,
} from './semantic'
import { Favorite, Keys, useApp } from './ui'
import './guideAssistant.css'
import { LocalAnswers, usePersonalAnswers, useLaunch } from './Agenda'

const examples = ['救赎边缘老四怎么打', '狼头催化怎么拿', '冰泰怎么保命', '虚猎 PvP 图文', '刚回坑怎么提光']
const starter = ['新手入坑', '回坑光等', '萌新武器该不该留', '黑话', '红框武器是什么', '宗师日落勇士']
const formats = ['全部', '路线', '视频', '图文', '笔记']

type Service = { enabled: boolean; model: string; terms: string[] }
type Ranking = { picks?: { id: string; quote: string }[]; error?: string; usage?: number[] }

function rankHits(hits: GuideHit[], ranking?: Ranking) {
  const picks = ranking?.picks?.map((p) => hits.find((h) => h.item.id === p.id)).filter((h) => !!h) || []
  if (!picks.length) return hits
  const works = [...picks, ...hits.filter((h) => !h.item.route && !picks.includes(h))]
  let i = 0
  return hits.map((h) => (h.item.route ? h : works[i++]))
}

function Result({ hit, quote, active }: { hit: GuideHit; quote?: string; active: boolean }) {
  const { open } = useApp()
  const { item: t, part } = hit
  const type = guideFormat(t)
  const route = t.route ? book[t.route] : undefined
  const Symbol =
    type === '路线' ? Route : type === '视频' ? CirclePlay : type === '笔记' ? SquarePen : FileText
  const meta = route
    ? [
        route.old ? '历史内容' : '副本导航',
        t.jump != null && route.parent && book[route.parent]?.name,
        t.jump != null ? route.steps[t.jump].objective : t.summary,
      ]
    : [
        t.author,
        t.sourceName || (t.id.startsWith('u-') ? '本机添加' : ''),
        t.published,
        t.language === '英文' && '英文',
      ]
  const url = t.url || t.video || t.videos?.[0]?.url
  return (
    <article className={'ga-result' + (active ? ' ga-active' : '')}>
      <button type="button" className="ga-open" onClick={() => open(t)}>
        <span className="ga-kind">
          <Symbol size={19} />
          {type}
        </span>
        <span className="ga-source">
          <strong>{t.title}</strong>
          <small>{meta.filter(Boolean).join(' · ')}</small>
          {!route && hit.reasons.length > 0 && (
            <span className="ga-reasons">{hit.reasons.slice(0, 5).join(' · ')}</span>
          )}
          {quote && <span className="ga-proof">原题或标签「{quote}」</span>}
        </span>
        <ArrowRight className="ga-forward" size={17} />
      </button>
      <div className="ga-tools">
        <Favorite item={t} />
        {url && (
          <button
            type="button"
            className="icon"
            title="在浏览器打开原作"
            aria-label={'打开原作 ' + t.title}
            onClick={() => external(url)}
          >
            <ArrowUpRight size={17} />
          </button>
        )}
      </div>
      {part && (
        <button type="button" className="ga-part" onClick={() => external(part.url)}>
          <CirclePlay size={15} />
          {part.title}
          <ArrowUpRight size={14} />
        </button>
      )}
    </article>
  )
}

function Context({ items, ask }: { items: Item[]; ask: (query: string) => void }) {
  const { state } = useContext(Connection)
  const { data, mini, open, overlay, nav } = useApp()
  const activity = currentActivity(state)
  const top = items[0]
  const p = top?.route ? book[top.route] : undefined
  const art = p && artUrl(p)
  const location = activityLocation(state)
  const step = p && p.steps[location?.jump ?? position(p, data)]
  const isSaved = location?.jump == null && p && data.progress[card[p.key].id] != null
  if (!activity) {
    const help = state.cached
      ? '正在查看离线快照。同步恢复后会继续匹配活动。'
      : !state.signed
        ? '连接 Bungie 后，可按游戏中的活动自动查找对应攻略。'
        : !state.follow
          ? '自动匹配已关闭，可以在「我的守护者」重新开启。'
          : state.activityError
            ? '活动同步失败。仍可按名称查找。'
            : '等待新的活动信息。也可以输入副本名查找。'
    return mini ? null : (
      <section className="ga-context">
        <h3>
          <Radio size={17} />
          当前活动
        </h3>
        <p>{help}</p>
        <button className="btn" onClick={() => nav('guardian')}>
          {state.signed ? '我的守护者' : '连接 Bungie'} <ArrowRight size={14} />
        </button>
      </section>
    )
  }
  return (
    <section className="ga-context">
      {art && !mini && <img src={art} alt="" />}
      <h3>
        <Radio size={17} />
        当前活动
      </h3>
      <strong>{activity.name}</strong>
      {!top ? (
        <p>当前活动没有对应的攻略。可按关卡名查找。</p>
      ) : (
        <>
          {step && location?.jump != null && (
            <small>
              {location.origin} · {label(step)} {step.mission || step.text.slice(0, 48)}
            </small>
          )}
          {location?.conflict && <small>当前任务无法唯一定位，请选择对应的步骤。</small>}
          {location?.evidence.map(({ i, signal }) => (
            <button className="btn" key={i} onClick={() => open({ ...location.item, jump: i })}>
              {signal.tracked ? '已追踪 · ' : ''}
              {label(location.path.steps[i])} · {location.path.steps[i].text.slice(0, 35)}
            </button>
          ))}
          {step && isSaved && (
            <small>
              本机上次阅读 · {label(step)} {step.mission || step.text.slice(0, 32)}
            </small>
          )}
          <div className="ga-actions">
            <button className="btn" onClick={() => open(top)}>
              {p ? (location?.jump != null ? '查看这一步' : isSaved ? '继续阅读' : '打开路线') : '查看原作'}{' '}
              <ArrowRight size={14} />
            </button>
            {!mini && (
              <button
                className="btn"
                onClick={() => overlay(top.jump != null ? top.id + '#jump-' + top.jump : top.id)}
              >
                <MonitorPlay size={15} />
                小窗
              </button>
            )}
          </div>
          {p?.steps?.[0]?.group === '遭遇战' && (
            <div className="ga-stages">
              {p.steps.map((s, i) => (
                <button key={s.id} title={s.text} onClick={() => ask(p.name + ' 第' + s.num + '关')}>
                  {i === p.steps.length - 1 ? '尾关' : '第' + s.num + '关'}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  )
}

export function GuideAssistant({ initialQuery = '' }: { initialQuery?: string }) {
  const { guides, data, nav, mini, open } = useApp()
  const { state } = useContext(Connection)
  const field = useRef<HTMLInputElement>(null)
  const [q, query] = useState(initialQuery)
  const [type, filter] = useState('全部')
  const [cursor, point] = useState(-1)
  const [count, show] = useState(6)
  const [service, setService] = useState<Service>()
  const [busy, wait] = useState(false)
  const [rank, setRank] = useState<{ signature: string; result: Ranking }>()
  const scope = useActivityScope(state, data.localSearch)
  const raw = q.trim()
  const personal = usePersonalAnswers(raw)
  const launch = useLaunch()
  const [forceGuides, toggleGuides] = useState('')
  const localAnswer = personal && forceGuides !== raw ? personal : undefined
  const activity = currentActivity(state)
  const local = scope.scoped ? scope.location?.path : undefined
  useEffect(() => {
    point(-1)
    show(6)
    setRank(undefined)
  }, [scope.location?.key, scope.scoped])
  useEffect(() => {
    if (!window.pywebview) return
    let current = true
    void rpc('assistant', { action: 'state' })
      .then((result) => {
        if (current && Array.isArray(result?.terms)) setService(result)
      })
      .catch(() => {})
    return () => {
      current = false
    }
  }, [])
  function ask(next: string) {
    toggleGuides('')
    query(next)
    filter('全部')
    point(-1)
    show(6)
    setRank(undefined)
  }
  useEffect(() => {
    ask(initialQuery)
    field.current?.focus()
  }, [initialQuery])
  const recs = useMemo(
    () => (activity ? recommendGuides(guides, state, data, 6) : []),
    [activity, guides, state, data],
  )
  const matches = useMemo(
    () =>
      lookupGuides(guides, raw, data, activity && (!scope.location || local) ? state : undefined, 24, local),
    [guides, raw, data, activity, state, local, scope.location?.key],
  )
  const defaults = useMemo<GuideHit[]>(() => {
    if (raw) return []
    if (recs.length) return recs.map((item) => ({ item, reasons: [category(item)] }))
    const recent = data.recent
      .map((id) => guides.find((t) => t.id === id) || Object.values(card).find((t) => t.id === id))
      .filter((t) => !!t)
    const items = recent.length
      ? recent.slice(0, 6)
      : starter.map((t) => lookupGuides(guides, t, data).hits[0]?.item).filter((t) => !!t)
    return [...new Set(items)].map((item) => ({ item, reasons: [category(item)] }))
  }, [recs, raw, data, guides])
  const hits = raw ? matches.hits : defaults
  const choices = formats.filter((k) => k === '全部' || hits.some((h) => guideFormat(h.item) === k))
  const selected = choices.includes(type) ? type : '全部'
  const visible = hits.filter((h) => selected === '全部' || guideFormat(h.item) === selected)
  const terms = matches.terms.filter((t) => service?.terms.includes(t)).slice(0, 8)
  const ids = visible
    .map((h) => h.item)
    .filter((t) => t.sourceName && !t.managed && !t.route && !data.custom.some((x) => x.id === t.id))
    .slice(0, 8)
    .map((t) => t.id)
  const signature = JSON.stringify([raw, ids, terms, selected])
  const ranked = rank?.signature === signature ? rank.result : undefined
  const results = rankHits(visible, ranked).slice(0, count)
  const canRank = service?.enabled && terms.length > 0 && ids.length > 1 && !matches.contextual
  const recent = defaults.some((h) => data.recent.includes(h.item.id))
  const heading = raw ? '检索结果' : recs.length ? '当前活动推荐' : recent ? '最近查看' : '新手常用攻略'
  async function rerank() {
    if (!service || !canRank || busy) return
    wait(true)
    point(-1)
    try {
      const result = await rpc('assistant', {
        action: 'rank',
        confirm: true,
        model: service.model,
        ids,
        terms,
      })
      if (!result) throw Error()
      setRank({ signature, result })
    } catch {
      setRank({ signature, result: { error: '服务暂时不可用' } })
    } finally {
      wait(false)
    }
  }
  function suggest(next: string) {
    ask(next)
    field.current?.focus()
    field.current?.scrollIntoView({ block: 'nearest' })
  }
  return (
    <div className="ga">
      <div className="ga-head">
        {mini && (
          <button className="icon" title="返回速查" onClick={() => nav('home')}>
            <ArrowLeft size={17} />
          </button>
        )}
        <h1>攻略助手</h1>
        {!mini && (
          <span>
            小窗速查 <Keys value={data.keys.assistant} />
          </span>
        )}
      </div>
      <div className="ga-search">
        {!mini && (
          <div className="ga-prompt">
            <Sparkles size={18} />
            想查哪个步骤或配装？
          </div>
        )}
        <div className="input ga-field">
          <Search size={18} />
          <input
            ref={field}
            type="text"
            placeholder={mini ? '输入问题或副本名' : '试试「救赎边缘老四怎么打」或「火猎怎么回血」'}
            aria-label="搜索原作和副本步骤"
            maxLength={160}
            autoComplete="off"
            spellCheck={false}
            value={q}
            onChange={(e) => ask(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Escape' && q) {
                e.stopPropagation()
                suggest('')
              }
              if (localAnswer) {
                if (e.key === 'Enter' || e.key === 'ArrowDown') {
                  e.preventDefault()
                  e.stopPropagation()
                  if (e.key === 'Enter') {
                    const first = localAnswer.rows[0]
                    if (first) launch(first)
                  } else
                    document
                      .querySelector<HTMLButtonElement>('.dayAnswer .dayContent:not(:disabled)')
                      ?.focus()
                }
                return
              }
              if (['ArrowDown', 'ArrowUp'].includes(e.key) && results.length) {
                e.preventDefault()
                e.stopPropagation()
                const i =
                  e.key === 'ArrowDown'
                    ? (cursor + 1) % results.length
                    : cursor <= 0
                      ? results.length - 1
                      : cursor - 1
                point(i)
                requestAnimationFrame(() =>
                  document.querySelector('.ga-active')?.scrollIntoView({ block: 'nearest' }),
                )
              }
              if (e.key === 'Enter' && (raw || cursor >= 0)) {
                e.preventDefault()
                e.stopPropagation()
                const t = results[Math.max(0, cursor)]
                if (t) open(t.item)
              }
            }}
          />
          {q && (
            <button title="清空" className="icon" onClick={() => suggest('')}>
              <X size={15} />
            </button>
          )}
        </div>
        <ActivityScope
          value={scope}
          change={() => {
            filter('全部')
            field.current?.focus()
          }}
        />
        <div className="ga-examples">
          {(local
            ? local.category === '主线'
              ? ['当前任务', '流程', '视频', '图文']
              : ['尾王', '隐藏宝箱', '解谜', '机制', '视频']
            : examples
          )
            .slice(0, mini ? 2 : 5)
            .map((text) => (
              <button key={text} onClick={() => suggest(text)}>
                {text}
              </button>
            ))}
        </div>
      </div>
      <LocalAnswers raw={raw} ask={suggest} result={localAnswer} />
      {localAnswer ? (
        <button className="btn" onClick={() => toggleGuides(raw)}>
          继续查找相关攻略 <ArrowRight size={14} />
        </button>
      ) : (
        <div className="ga-layout">
          <div className="ga-side">
            {(!mini || !raw) && <Context items={recs} ask={suggest} />}
            {window.pywebview && (canRank || !mini) && (
              <details className="ga-ai">
                <summary>
                  <Sparkles size={16} />
                  DeepSeek 重排
                  <ChevronDown size={15} />
                </summary>
                {!service?.enabled ? (
                  <>
                    <p>
                      本机检索可直接使用。如需按原题和标签重排，请在「攻略更新 → 服务配置」选择 DeepSeek
                      官方。
                    </p>
                    <button className="btn" onClick={() => nav('discovery')}>
                      攻略更新 <ArrowRight size={14} />
                    </button>
                  </>
                ) : !canRank ? (
                  <p>输入检索词并匹配至少两篇内置原作后可用。当前活动推荐仅在本机进行。</p>
                ) : (
                  <>
                    <small>{service.model}</small>
                    <p>仅发送以下检索词与 {ids.length} 篇内置原作的标题和标签。每次点击发起一次计费请求。</p>
                    <strong>{terms.join(' · ')}</strong>
                    <button className="btn" disabled={busy || !!ranked?.picks} onClick={rerank}>
                      {busy ? (
                        <>
                          <LoaderCircle className="spin" size={14} />
                          重排中…
                        </>
                      ) : (
                        '付费重排一次'
                      )}
                    </button>
                    {ranked && (
                      <button className="btn" onClick={() => setRank(undefined)}>
                        恢复本机排序
                      </button>
                    )}
                    {ranked?.usage && (
                      <small>
                        用量 · 输入 {ranked.usage[0]}，输出 {ranked.usage[1]} tokens
                      </small>
                    )}
                  </>
                )}
              </details>
            )}
            {!mini && (
              <section className="ga-info">
                <button onClick={() => nav('routes')}>
                  <Route size={16} />
                  浏览副本导航
                  <ArrowRight size={15} />
                </button>
                <button onClick={() => nav('build')}>
                  <BookOpen size={16} />
                  浏览配装攻略
                  <ArrowRight size={15} />
                </button>
              </section>
            )}
          </div>
          <div className="ga-body">
            <div className="ga-caption">
              <h2>{heading}</h2>
              <small aria-live="polite">
                {visible.length} 条 · {ranked?.picks?.length ? '已核验原文片段' : '本机检索'}
              </small>
            </div>
            {raw && (matches.terms.length > 0 || (matches.contextual && !local)) && (
              <div className="ga-terms">
                {!local && matches.contextual && activity && (
                  <b>当前活动 · {matches.scope?.name || activity.name}</b>
                )}
                {matches.terms.slice(0, 8).map((t) => (
                  <span key={t}>{t}</span>
                ))}
              </div>
            )}
            {raw && choices.length > 2 && (
              <div className="ga-filters">
                <ListFilter size={16} />
                {choices.map((k) => (
                  <button
                    key={k}
                    aria-pressed={selected === k}
                    onClick={() => {
                      filter(k)
                      point(-1)
                      show(6)
                    }}
                  >
                    {k}
                  </button>
                ))}
              </div>
            )}
            {matches.notice && <p className="ga-note">{matches.notice}</p>}
            {ranked && (
              <p className="ga-note" role="status">
                {ranked.error
                  ? ranked.error + '，已保留本机排序。'
                  : ranked.picks?.length
                    ? 'DeepSeek 已重排。下方引文均来自对应原题或标签。'
                    : '没有足够的原文证据，已保留本机排序。'}
              </p>
            )}
            <div className="ga-list">
              {results.map((hit, i) => (
                <Result
                  key={hit.item.id}
                  hit={hit}
                  active={i === cursor}
                  quote={ranked?.picks?.find((p) => p.id === hit.item.id)?.quote}
                />
              ))}
              {!results.length && (
                <div className="ga-empty">
                  <Search size={22} />
                  <strong>未找到匹配的攻略</strong>
                  <p>试试完整活动名、职业或装备别名。</p>
                  <button className="btn" onClick={() => nav('routes')}>
                    浏览副本导航
                  </button>
                </div>
              )}
            </div>
            {results.length < visible.length && (
              <button className="btn ga-more" onClick={() => show(count + 6)}>
                查看更多 <ChevronDown size={15} />
              </button>
            )}
            {raw && !mini && window.pywebview && matches.scope && (
              <button className="btn ga-more" onClick={() => nav('discover-' + matches.scope!.key)}>
                检索「{matches.scope.name}」新攻略 <ArrowRight size={15} />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

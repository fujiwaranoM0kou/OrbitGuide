import { GuideHealth } from './GuideHealth'
import { ObjectiveReview } from './ObjectiveReview'
import { useEffect, useState, useRef } from 'react'
import {
  CalendarClock,
  Check,
  ChevronRight,
  LibraryBig,
  RefreshCw,
  Search,
  Square,
  TriangleAlert,
} from 'lucide-react'
import { rpc } from './core'
import { LinkBtn, useApp, Empty } from './ui'
import { book, card, label } from './routeIndex'
import './weekly.css'

type Point = { part: number; url: string; quote: string }
type Row = {
  id: string
  state: 'review' | 'manual' | 'auto' | 'rejected'
  route: string
  url: string
  title: string
  site: string
  lang: string
  medium: string
  author: string
  published: string
  tags: string[]
  steps: Record<string, Point>
  possible: Record<string, Point>
  grade?: 'A' | 'B' | 'C'
  cross?: string[]
  version?: string
  issues: string[]
  quote: string
  verdict: string
  created: number
  dateType?: string
}
type Run = {
  current: string
  started: number
  finished: number
  status: string
  done: number
  total: number
  search: number
  models: number
  automatic: number
  review: number
  steps: number
  message?: string
  errors: [string, string][]
  prefetched?: number
  initial?: boolean
  objectives?: { changed: number; warnings: number; baseline: boolean }
}
type Snapshot = {
  enabled: boolean
  next: number
  rows: Row[]
  gaps: Record<string, { page: boolean; steps: string[]; unsplit?: boolean }>
  chinese?: Record<string, { page: boolean; steps: string[]; unsplit?: boolean }>
  run: Run
  history: Run[]
}
const fmt = (t: number) =>
  t
    ? new Date(t * 1000).toLocaleString('zh-CN', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '未安排'
const states: Record<string, string> = {
  complete: '已完成',
  running: '正在运行',
  partial: '部分完成',
  limited: '达到本轮上限',
  error: '运行失败',
  interrupted: '上次中断',
  stopped: '已停止',
}
const statuses = { manual: '已确认', auto: '自动入库', review: '待审核', rejected: '已忽略' }
export function Weekly() {
  const { open, toast } = useApp()
  const [snap, set] = useState<Snapshot>()
  const [filter, choose] = useState('待审核'),
    [q, search] = useState(''),
    [err, fail] = useState(''),
    [busy, wait] = useState(false)
  const lastFinished = useRef<number | undefined>(undefined)
  const serial = useRef(0),
    timer = useRef(0)
  async function send(action = 'state', options: object = {}) {
    const v = ++serial.current
    if (action !== 'state') wait(true)
    clearTimeout(timer.current)
    try {
      const result = await rpc('weekly', { action, ...options })
      if (v !== serial.current) return
      if (!result || result.error) throw Error(result?.error || '请在 Windows 桌面版管理每周攻略。')
      fail('')
      set(result)
      if (action === 'review') toast('审核结果已保存')
      if (action !== 'state' || result.run?.finished !== lastFinished.current)
        window.dispatchEvent(new Event('orbitLibrary'))
      lastFinished.current = result.run?.finished
      timer.current = window.setTimeout(
        () => void send(),
        action === 'run' || result.run?.status === 'running' ? 1300 : 20000,
      )
    } catch (e) {
      if (v === serial.current) fail(e instanceof Error ? e.message : '无法连接本机攻略库')
    } finally {
      if (v === serial.current) wait(false)
    }
  }
  useEffect(() => {
    void send()
    return () => {
      serial.current++
      clearTimeout(timer.current)
    }
  }, [])
  if (err)
    return (
      <div className="panel">
        <p>{err}</p>
        <button className="btn" onClick={() => void send()}>
          重试
        </button>
      </div>
    )
  if (!snap) return <p>正在读取本机攻略库…</p>
  const { run, rows, gaps, chinese = {} } = snap
  const allSteps = Object.values(book).reduce((sum, p) => sum + p.steps.length, 0)
  const zhMissing = Object.values(chinese).reduce((n, g) => n + g.steps.length, 0)
  const langView = filter === '中文缺口'
  const running = run.status === 'running'
  const accepted = rows.filter((r) => r.state === 'auto' || r.state === 'manual')
  const pending = rows.filter((r) => r.state === 'review')
  const fillsGap = (r: Row) =>
    Object.keys(r.possible).some(
      (id) =>
        gaps[r.route]?.steps.includes(id) || (r.lang === '中文' && chinese[r.route]?.steps.includes(id)),
    )
  const partial = accepted
    .filter((r) => Object.keys(r.possible).length > 0)
    .sort(
      (a, b) =>
        Number(fillsGap(b)) - Number(fillsGap(a)) || Number(b.lang === '中文') - Number(a.lang === '中文'),
    )
  const numSteps = Object.values(gaps).reduce((n, v) => n + v.steps.length, 0)
  const pages = Object.values(gaps).filter((g) => g.page).length
  const outdated = accepted.filter((r) => r.version)
  const names = ['待审核', '分步待核', '已入库关联', '已忽略', '版本复核', '待补齐', '中文缺口', '运行记录']
  const lists = [pending, partial, accepted, rows.filter((r) => r.state === 'rejected'), outdated]
  const counts = [
    ...lists.map((a) => a.length),
    Object.keys(gaps).length,
    Object.keys(chinese).length,
    snap.history.length,
  ]
  counts[1] = partial.reduce((n, r) => n + Object.keys(r.possible).length, 0)
  const term = q.trim().toLowerCase()
  const subset = (lists[names.indexOf(filter)] || []).filter((r) =>
    [r.title, r.author, ...r.tags, book[r.route]?.name].join(' ').toLowerCase().includes(term),
  )
  const decide = (r: Row, decision: string, step?: string) =>
    send('review', { decision, id: r.id, route: r.route, step })
  return (
    <div className="wk">
      <section className="wkHero panel">
        <div className="wkHead">
          <h2>
            <CalendarClock />
            每周一 20:00
          </h2>
          <span className={snap.enabled ? 'wkOn' : ''}>
            {snap.enabled ? '下次运行 · ' + fmt(snap.next) : '已暂停'}
          </span>
          <div className="grow" />
          <button className="btn" disabled={busy} onClick={() => send('schedule', { value: !snap.enabled })}>
            {snap.enabled ? '暂停每周更新' : '开启每周更新'}
          </button>
          <button disabled={busy} className="primary" onClick={() => send(running ? 'stop' : 'run')}>
            {running ? <Square size={15} /> : <RefreshCw size={15} />}
            {running ? '停止本轮' : '立即刷新'}
          </button>
        </div>
        <p>DeepSeek 按量计费 · 每轮上限 40 次搜索、42 次模型调用</p>
        <div className="wkMetrics">
          <button onClick={() => choose('已入库关联')}>
            <strong>{new Set(accepted.map((r) => r.id)).size}</strong>已收录原作
          </button>
          <button onClick={() => choose('待审核')}>
            <strong>{pending.length}</strong>待审核关联
          </button>
          <button onClick={() => choose('待补齐')}>
            <strong>{pages}</strong>缺原作的活动
          </button>
          <button onClick={() => choose('待补齐')}>
            <strong>{numSteps}</strong>缺直达的步骤
          </button>
        </div>
        {snap.chinese && allSteps > 0 && (
          <button
            className="wkLang"
            onClick={() => {
              choose('中文缺口')
              search('')
            }}
            aria-pressed={langView}
          >
            <span>
              中文直达{' '}
              <b>
                {allSteps - zhMissing} / {allSteps}
              </b>
            </span>
            <span className="wkLangTrack">
              <span style={{ width: ((allSteps - zhMissing) * 100) / allSteps + '%' }} />
            </span>
            <span>
              {zhMissing - numSteps} 步仅英文 · {numSteps} 步缺定位
            </span>
            <ChevronRight size={14} />
          </button>
        )}
        {run.status && (
          <small>
            {states[run.status]}　{running ? run.current : fmt(run.finished)}　·　{run.done} / {run.total}{' '}
            个方向 {run.message}
          </small>
        )}
        {running && <progress max={run.total || 1} value={run.done} />}
      </section>
      <ObjectiveReview finished={run.finished} running={running} />
      <GuideHealth
        onReview={(title) => {
          choose('已入库关联')
          search(title)
        }}
      />
      <div className="wkHead wkBar">
        <div className="chips">
          {names.map((n, i) => (
            <button
              className={n === filter ? 'active' : ''}
              key={n}
              onClick={() => {
                choose(n)
                search('')
              }}
            >
              {n} {counts[i]}
            </button>
          ))}
        </div>
        {filter !== '运行记录' && (
          <div className="input">
            <Search size={15} />
            <input value={q} placeholder="名称、作者、标签" onChange={(e) => search(e.target.value)} />
          </div>
        )}
      </div>
      {filter === '运行记录' ? (
        snap.history.map((h) => (
          <details className="wkRow" key={h.started}>
            <summary>
              {fmt(h.started)}　{states[h.status]}　·　新增 {h.automatic} 条关联，待审 {h.review} 条　·　
              {h.errors.length} 条提示
            </summary>
            <p>
              {h.initial
                ? '首次补库 · 含多轮复核，费用以 DeepSeek 账单为准'
                : `搜索 ${(h.prefetched || 0) + h.search} 次　模型调用 ${h.models} 次`}
              　分步定位 {h.steps} 条
              {h.objectives && (
                <>
                  　词条{h.objectives.baseline ? '已建立基线' : '变更 ' + h.objectives.changed + ' 步'} ·{' '}
                  {h.objectives.warnings} 步需复核
                </>
              )}
            </p>
            {h.message}
            <small>{h.errors.map((v) => v.join(' · ')).join('　')}</small>
          </details>
        ))
      ) : filter === '待补齐' || langView ? (
        <>
          {langView && (
            <p>
              按已核对的中文图文段落、视频分 P
              或章节统计。每周优先检索缺口，现有英文定位继续保留。点击步骤查看原作。
            </p>
          )}
          {!Object.keys(langView ? chinese : gaps).length && (
            <Empty>
              {langView ? '已收录范围内每步都有中文定位。' : '所有步骤都已有原作定位，可继续查看中文缺口。'}
            </Empty>
          )}
          {Object.entries(langView ? chinese : gaps)
            .filter(([k]) =>
              [
                book[k].name,
                book[k].category,
                book[k].english,
                ...book[k].steps.flatMap((s) => [s.objective, s.text]),
              ]
                .join(' ')
                .toLowerCase()
                .includes(term),
            )
            .sort(([, a], [, b]) => b.steps.length - a.steps.length)
            .map(([k, g]) => {
              const p = book[k]
              return (
                <div key={k} className="wkRow">
                  <div className="wkHead">
                    <strong>{p.name}</strong>
                    <small>
                      {p.category}　{!langView && g.page ? '缺少已核验原作' : ''}　
                      {g.steps.length
                        ? g.steps.length + (langView ? ' 步缺中文' : ' 步缺直达')
                        : g.unsplit
                          ? '尚未拆分步骤'
                          : ''}
                    </small>
                    <div className="grow" />
                    <button className="btn" onClick={() => open(card[k])}>
                      查看目录
                      <ChevronRight size={14} />
                    </button>
                  </div>
                  <div className="wkPills">
                    {p.steps.map(
                      (s, i) =>
                        g.steps.includes(s.id) && (
                          <button
                            key={s.id}
                            title={s.objective || s.text}
                            onClick={() => open({ ...card[k], jump: i })}
                          >
                            {label(s)}
                            {langView && gaps[k]?.steps.includes(s.id) ? ' · 缺定位' : ''}
                          </button>
                        ),
                    )}
                  </div>
                </div>
              )
            })}
        </>
      ) : (
        <>
          {filter === '已入库关联' && (
            <p>证据等级 A 有分步定位，B 已核实原作，C 需核对资料或适用版本。个人 Tier 由你设置。</p>
          )}
          {filter === '版本复核' && (
            <p>旧版标记或满 180 天的时效内容需复核。确认失效后可撤下关联，已入库的其他原作不受影响。</p>
          )}
          {filter === '分步待核' && (
            <p>优先显示可补中文或缺少定位的步骤。原作已收录，核对作者分段后再确认定位。</p>
          )}
          {!subset.length && <Empty>当前筛选下没有条目。</Empty>}
          {subset.map((r) => {
            const p = book[r.route],
              inBook = r.state === 'auto' || r.state === 'manual'
            const count = Object.keys(r.possible).length
            return (
              <details key={r.route + r.id + filter} className="wkRow">
                <summary>
                  <span className="wkRoute">{p?.name || r.tags[1]}</span>
                  <span className="grow">
                    <strong>{r.title}</strong>
                    <small>
                      {[
                        r.author || r.site,
                        r.lang,
                        r.medium,
                        (r.dateType || '发布') + ' ' + r.published,
                        ...r.tags.slice(0, 4),
                      ].join(' · ')}
                    </small>
                  </span>
                  <span>
                    {filter === '分步待核'
                      ? (fillsGap(r) ? '可补缺 · ' : '') + count + ' 步待核'
                      : (r.grade ? '证据 ' + r.grade + ' · ' : '') + statuses[r.state]}
                  </span>
                  <ChevronRight size={16} />
                </summary>
                <div className="wkBody">
                  <div className="wkHead">
                    <LinkBtn url={r.url}>打开原作 · {r.site}</LinkBtn>
                    <small>DeepSeek · {r.verdict}</small>
                  </div>
                  <blockquote>{r.quote}</blockquote>
                  {inBook && Object.keys(r.steps).length > 0 && (
                    <small>
                      已确认 {Object.keys(r.steps).length} 步 · {r.cross?.length || 0}{' '}
                      步有跨站原作可对照。跨站来源可能存在转载，请对照原作者和版本。
                    </small>
                  )}
                  {r.version && <p className="warn">{r.version}</p>}
                  {!!r.issues.length && (
                    <p className="warn">
                      <TriangleAlert size={14} /> {r.issues.join(' · ')}
                    </p>
                  )}
                  <div className="wkHead">
                    {r.state === 'review' && (
                      <button disabled={busy} className="primary" onClick={() => decide(r, 'approve')}>
                        <Check size={15} />
                        确认收录
                      </button>
                    )}
                    {inBook && p && (
                      <button className="btn" onClick={() => open(card[p.key])}>
                        <LibraryBig size={16} />
                        查看副本
                      </button>
                    )}
                    {r.state !== 'rejected' && (
                      <button className="btn" disabled={busy} onClick={() => decide(r, 'reject')}>
                        {inBook ? '撤下这条关联' : '忽略这条关联'}
                      </button>
                    )}
                    {r.state !== 'review' && (
                      <button className="btn" disabled={busy} onClick={() => decide(r, 'restore')}>
                        移回待审
                      </button>
                    )}
                  </div>
                  {p &&
                    p.steps.map((s) => {
                      const fixed = r.steps[s.id],
                        pt = fixed || r.possible[s.id]
                      if (!pt || (filter === '分步待核' && fixed)) return null
                      return (
                        <div key={s.id} className="wkStep">
                          <strong>
                            {gaps[r.route]?.steps.includes(s.id) && <span className="warn">缺直达 · </span>}
                            {!gaps[r.route]?.steps.includes(s.id) &&
                              chinese[r.route]?.steps.includes(s.id) &&
                              r.lang === '中文' && <span className="wkOn">缺中文 · </span>}
                            {label(s)} · {s.objective || s.text}
                            {r.cross?.includes(s.id) && <small>　跨站可对照</small>}
                          </strong>
                          <LinkBtn url={pt.url}>
                            {pt.part ? 'P' + pt.part + ' · ' : ''}
                            {pt.quote}
                          </LinkBtn>
                          {inBook && (
                            <div className="wkHead">
                              <button
                                className="btn"
                                disabled={busy}
                                onClick={() => decide(r, fixed ? 'unpin' : 'approve', s.id)}
                              >
                                {fixed ? '移回分步待核' : '确认此步骤'}
                              </button>
                              {!fixed && (
                                <button
                                  className="btn"
                                  disabled={busy}
                                  onClick={() => decide(r, 'dismiss', s.id)}
                                >
                                  不匹配
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )
                    })}
                </div>
              </details>
            )
          })}
        </>
      )}
    </div>
  )
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { CalendarCheck, ChevronDown, FileSearch, RefreshCw, Square } from 'lucide-react'
import { rpc } from './core'
import { LinkBtn } from './ui'
import './guideHealth.css'

const kinds = {
  missing: '疑似失效',
  restricted: '访问受限',
  limited: '原站限流',
  redirect: '发生跳转',
  renamed: '标题有变',
  fragment: '定位有变',
  version: '核对版本',
  unknown: '暂未核实',
}
const labels: Record<string, string> = {
  complete: '已完成',
  stopped: '已停止',
  running: '检查中',
  limited: '原站限流',
  interrupted: '上次中断',
  error: '检查失败',
}
type Warning = {
  id: string
  site: string
  title: string
  url: string
  routes: string[]
  published: string
  origin?: string
  kind: keyof typeof kinds
  reason: string
  checked: number
  current?: string
  version?: string
}
type Health = {
  busy: boolean
  enabled: boolean
  next: number
  earliest: number
  checked: number
  total: number
  fresh?: number
  extended?: boolean
  batch: number
  warnings: Warning[]
  run: { status?: string; finished?: number; done?: number; total?: number }
}
const date = (stamp: number) =>
  new Date(stamp * 1000).toLocaleString('zh-CN', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

export function GuideHealth({ onReview }: { onReview?: (title: string) => void }) {
  const [health, set] = useState<Health>()
  const [pending, wait] = useState(false)
  const [error, fail] = useState('')
  const [expanded, expand] = useState(false)
  const [kind, filter] = useState('')
  const [count, limit] = useState(6)
  const revision = useRef(0)
  const timer = useRef(0)
  const section = useRef<HTMLElement>(null)
  const send = useCallback(async function send(action = 'state', enabled?: boolean) {
    const version = ++revision.current
    window.clearTimeout(timer.current)
    if (action !== 'state') wait(true)
    try {
      const reply = await rpc('guide-health', { action, enabled })
      if (version !== revision.current) return
      if (!reply?.warnings) throw Error(reply?.error || '暂时无法读取原作检查记录。')
      set(reply)
      fail(reply.error || '')
      timer.current = window.setTimeout(() => void send(), reply.busy ? 1700 : 30000)
    } catch (e) {
      if (version === revision.current) fail(e instanceof Error ? e.message : '暂时无法连接本机攻略库。')
    } finally {
      if (version === revision.current) wait(false)
    }
  }, [])
  useEffect(() => {
    const refresh = () => void send()
    refresh()
    window.addEventListener('orbitLibrary', refresh)
    return () => {
      revision.current++
      window.clearTimeout(timer.current)
      window.removeEventListener('orbitLibrary', refresh)
    }
  }, [send])

  if (!health)
    return error ? (
      <small className="guideHealthError">
        {error}{' '}
        <button className="link" onClick={() => void send()}>
          重试
        </button>
      </small>
    ) : null
  const { busy, enabled, next, warnings, total, checked, earliest, run, batch } = health
  const now = Date.now() / 1000
  const rows = warnings.filter((r) => !kind || r.kind === kind || (kind === 'version' && !!r.version))
  function locate(title: string) {
    onReview?.(title)
    expand(false)
    requestAnimationFrame(() =>
      section.current?.parentElement?.querySelector('.wkBar')?.scrollIntoView({ block: 'start' }),
    )
  }
  return (
    <section ref={section} className="guideHealth" aria-label="原作健康检查">
      <div className="wkHead">
        <FileSearch size={18} />
        <strong>原作健康检查</strong>
        <button
          className={'ghToggle' + (warnings.length ? ' flagged' : '')}
          aria-expanded={expanded}
          onClick={() => expand(!expanded)}
        >
          {warnings.length} 条警示 <ChevronDown size={15} />
        </button>
        <span className="grow" />
        <button
          className="btn"
          aria-pressed={enabled}
          disabled={pending}
          onClick={() => void send('schedule', !enabled)}
        >
          <CalendarCheck size={14} />
          {enabled ? '关闭每周检查' : '开启每周检查'}
        </button>
        <button
          className="btn"
          disabled={pending || (!busy && (!total || earliest > now))}
          onClick={() => void send(busy ? 'stop' : 'run')}
        >
          {busy ? <Square size={14} /> : <RefreshCw size={14} />}
          {busy ? '停止检查' : '检查下一批'}
        </button>
      </div>
      <small aria-live="polite">
        已检查 {checked} / {total} 个来源{health.fresh != null && ' · 近七天检查 ' + health.fresh}
        {run.status && ' · ' + labels[run.status] + ' ' + run.done + ' / ' + run.total}
        {run.finished ? ' · ' + date(run.finished) : ''}
        {enabled && (next > now ? ' · 下次周检 ' + date(next) : total ? ' · 等待后台检查' : ' · 周检已开启')}
        {!busy && total > 0 && earliest > now && ' · 可再次检查 ' + date(earliest)}
      </small>
      {busy && <progress value={run.done || 0} max={run.total || batch} aria-label="本轮检查进度" />}
      {error && <small className="warn">{error}</small>}
      {expanded && (
        <>
          <div className="wkHead ghTools">
            <label className="ghExtended">
              <input
                type="checkbox"
                disabled={pending || busy}
                checked={!!health.extended}
                onChange={(event) => void send('extended', event.target.checked)}
              />
              含内置攻略、章节与个人收录
            </label>
          </div>
          <div className="wkHead ghTools">
            <small className="grow">
              应用运行期间轮流核对原作，每批至多 {batch} 个。
              {health.extended
                ? '开启周检后每隔至少 30 分钟续查未覆盖的来源，每个来源每周自动检查一次。'
                : '每周自动检查一批需单独开启。'}
              手动检查每个来源每天最多一次。只读原站，视频核对作品信息，图文章节核对静态页面。不会调用模型或自动撤下攻略。
            </small>
            <select
              aria-label="检查警示类型"
              value={kind}
              onChange={(e) => {
                filter(e.target.value)
                limit(6)
              }}
            >
              <option value="">全部警示</option>
              {Object.entries(kinds).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          {rows.length ? (
            rows.slice(0, count).map((r) => (
              <article key={r.id}>
                <div className="wkHead">
                  <span className={'ghKind gh-' + r.kind}>{kinds[r.kind]}</span>
                  <strong className="grow">{r.title}</strong>
                  <small>{date(r.checked)}</small>
                </div>
                <small>
                  {[r.origin || '已入库', r.site, r.published, ...r.routes].filter(Boolean).join(' · ')}
                </small>
                <p>
                  {r.reason}
                  {r.current && ' 现标题「' + r.current + '」'}
                  {r.version && ' ' + r.version}
                </p>
                <div className="wkHead">
                  {r.url && <LinkBtn url={r.url}>打开原作</LinkBtn>}
                  {onReview && !r.origin && (
                    <button className="link" onClick={() => locate(r.title)}>
                      定位到已入库关联
                    </button>
                  )}
                </div>
              </article>
            ))
          ) : (
            <small>{checked ? '当前筛选下没有警示。' : '尚未检查原作。'}</small>
          )}
          {rows.length > count && (
            <button className="link" onClick={() => limit(count + 6)}>
              继续查看 · 剩余 {rows.length - count} 条
            </button>
          )}
        </>
      )}
    </section>
  )
}

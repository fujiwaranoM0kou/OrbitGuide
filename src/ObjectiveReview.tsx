import { useEffect, useRef, useState } from 'react'
import { rpc } from './core'
import { book, card, label } from './routeIndex'
import { useApp } from './ui'
import './ObjectiveReview.css'

type Version = { checkedAt: number; digest: string; snapshot: string; installed?: string }
type Report = Version & {
  version: number
  previous?: Version
  total: number
  linked: number
  chinese: number
  sources: number
  checked: number
  pending: number
  cache: boolean
  warnings: Record<string, string[]>
  changes: { id: string; added: string[]; removed: string[] }[]
}

const date = (t: number) => new Date(t * 1000).toLocaleString('zh-CN')
function ReviewStep({ id, lines }: { id: string; lines: string[] }) {
  const { open } = useApp()
  const [route, sid] = id.split('/')
  const page = book[route]
  const step = page?.steps.find((s) => s.id === sid)
  return (
    <div className="wkStep">
      <div className="wkHead">
        <strong>
          {page?.name || route} · {step && label(step)} · {sid}
        </strong>
        {page && (
          <button className="btn" onClick={() => open(card[route])}>
            查看路线
          </button>
        )}
      </div>
      {lines.map((line, i) => (
        <div key={i}>{line}</div>
      ))}
    </div>
  )
}

export function ObjectiveReview({ finished, running }: { finished?: number; running: boolean }) {
  const [data, set] = useState<{ latest?: Report; lastChanges?: Report }>({})
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const serial = useRef(0)
  async function refresh(audit = false) {
    const current = ++serial.current
    wait(true)
    try {
      const result = await rpc('weekly', { action: audit ? 'auditObjectives' : 'objectiveReport' })
      if (serial.current !== current) return
      if (!result || result.error) throw Error(result?.error || '无法读取本地复核记录')
      set(result)
      fail('')
    } catch (e) {
      if (serial.current === current) fail(e instanceof Error ? e.message : '复核未完成')
    } finally {
      if (serial.current === current) wait(false)
    }
  }
  useEffect(() => {
    void refresh()
    return () => {
      serial.current++
    }
  }, [finished])
  const r = data.latest
  const changed = r?.changes.length ? r : data.lastChanges
  return (
    <details className="objectiveReview panel">
      <summary>
        目标词条复核　
        {r
          ? (r.previous ? '变更 ' + r.changes.length + ' 步' : '已建立基线') +
            ' · ' +
            Object.keys(r.warnings).length +
            ' 步需复核'
          : '尚未复核'}
      </summary>
      <div className="wkHead">
        <button className="btn" disabled={busy || running} onClick={() => void refresh(true)}>
          本地复核
        </button>
        <small>仅对比本机资料，不联网、不计费，不修改识别规则。每次复核保存新基线。</small>
      </div>
      {error && <p className="warn">{error}</p>}
      {r && (
        <>
          <p>
            {date(r.checkedAt)} · 共 {r.total} 步，{r.linked} 步有定位，{r.chinese} 步有中文定位。{r.pending}{' '}
            条素材仍待验证。
          </p>
          <small>
            词条 v{r.version} · 随包清单 {r.snapshot} · SHA-256 {r.digest}
          </small>
          {r.previous && (
            <small>
              上次 {date(r.previous.checkedAt)} · 随包清单 {r.previous.snapshot} · SHA-256 {r.previous.digest}
            </small>
          )}
          <p className={r.installed && r.installed !== r.snapshot ? 'warn' : ''}>
            已安装清单 {r.installed || '未检测到单独安装的清单'}
            {r.installed && r.installed !== r.snapshot && ' · 与随包版本不同，需核对适用性'} ·{' '}
            {r.cache ? '已对照缓存的中文目标行' : '无匹配缓存，未对照中文目标行'}
          </p>
          <small>
            原站巡检记录覆盖 {r.checked} / {r.sources} 部原作。记录可能过期，可在原站巡检中重新核对。
          </small>
          {changed && (
            <details open={!!r.changes.length}>
              <summary>
                {r.changes.length ? '本次变更' : '最近一次有变更'} · {date(changed.checkedAt)} ·{' '}
                {changed.changes.length} 步
              </summary>
              {changed.changes.map((c) => (
                <ReviewStep
                  key={c.id}
                  id={c.id}
                  lines={[...c.removed.map((x) => '− ' + x), ...c.added.map((x) => '+ ' + x)]}
                />
              ))}
            </details>
          )}
          {Object.entries(r.warnings).map(([id, lines]) => (
            <ReviewStep key={id} id={id} lines={lines} />
          ))}
        </>
      )}
    </details>
  )
}

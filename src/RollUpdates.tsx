import { useEffect, useState } from 'react'
import { CalendarCheck, RefreshCw } from 'lucide-react'
import { rpc } from './core'
import { LinkBtn } from './ui'
import type { WishInfo } from './guardianTypes'

type Status = {
  revision: string
  source: string
  enabled: boolean
  installed: boolean
  checked: number
  next: number
  busy: boolean
  positive: number
  negative: number
  error?: string
}
const date = (seconds: number) => new Date(seconds * 1000).toLocaleString('zh-CN', { hour12: false })

export default function RollUpdates({ info, refresh }: { info?: WishInfo; refresh?: () => void }) {
  const [state, setState] = useState<Status>()
  const [waiting, setWaiting] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    let stopped = false
    let timer: number
    if (waiting) return
    async function inspect() {
      try {
        const result = await rpc('wishlist', { action: 'state' })
        if (stopped) return
        if (!result?.revision) {
          setError(result?.error || '请在星轨桌面应用中管理清单。')
          return
        }
        setState(result)
        setError('')
        timer = window.setTimeout(inspect, result.busy ? 1500 : 15000)
      } catch {
        if (!stopped) setError('暂时无法读取清单状态。')
      }
    }
    void inspect()
    return () => {
      stopped = true
      window.clearTimeout(timer)
    }
  }, [waiting])

  async function change(action: 'refresh' | 'schedule') {
    setWaiting(true)
    setMessage('')
    try {
      const result = await rpc('wishlist', { action, enabled: !state?.enabled })
      if (!result?.revision) {
        setError(result?.error || '没有收到清单更新结果。')
        return
      }
      setState(result)
      if (!result.error && !result.busy && action === 'refresh') {
        setMessage(result.revision === state?.revision ? '已核对，当前清单与上游一致。' : '已安装新版本。')
      }
    } catch {
      setError('未能确认更新结果，请稍后查看清单状态。')
    } finally {
      setWaiting(false)
    }
  }

  const stale = info && state && info.revision !== state.revision
  const busy = waiting || state?.busy
  return (
    <section className="rollUpdates" aria-label="DIM 清单更新">
      <div className="rollLine">
        <strong>DIM · Choosy Voltron</strong>
        {state && (
          <div className="rollControls">
            <button disabled={busy} onClick={() => void change('schedule')} aria-pressed={state.enabled}>
              <CalendarCheck size={15} />
              每周检查{state.enabled ? '已开启' : '已关闭'}
            </button>
            <button disabled={busy} onClick={() => void change('refresh')}>
              <RefreshCw size={15} className={busy ? 'spin' : ''} /> {busy ? '正在处理' : '立即检查'}
            </button>
          </div>
        )}
      </div>
      {state && (
        <>
          <div className="rollLinks">
            <LinkBtn url={state.source}>
              {state.installed ? '本机更新' : '随附版本'} · {state.revision.slice(0, 8)}
            </LinkBtn>
            <small>
              {state.positive.toLocaleString('zh-CN')} 行推荐 · {state.negative.toLocaleString('zh-CN')}{' '}
              行明确负评
            </small>
          </div>
          <small>
            {state.checked ? '上次核对 ' + date(state.checked) : '尚未成功联网核对'}
            {state.enabled &&
              (state.next * 1000 > Date.now() ? ' · 下次检查 ' + date(state.next) : ' · 等待后台检查')}
          </small>
        </>
      )}
      <small>
        只从 GitHub 获取公开清单，保留本机库存隐私。启用周更后，应用运行时每 7 天检查一次，错过会补查。Aegis
        仍使用随附版本。
      </small>
      <div aria-live="polite">
        {error || state?.error ? (
          <small className="warn">{error || state?.error}</small>
        ) : (
          message && <small className="lit">{message}</small>
        )}
        {stale && (
          <small className="lit">
            当前库存仍按 {info.revision.slice(0, 8)} 评价。
            {refresh ? (
              <button className="link" onClick={refresh}>
                同步库存重新评价
              </button>
            ) : (
              '下次联网同步后重新评价。'
            )}
          </small>
        )}
      </div>
    </section>
  )
}

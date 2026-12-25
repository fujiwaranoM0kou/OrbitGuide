import { useState, useEffect } from 'react'
import { Radio } from 'lucide-react'
import type { Session } from './Account'
import { activityLocation, activityExpiry } from './semantic'
import './activityScope.css'

export function useActivityScope(state: Session, defaultLocal: boolean) {
  const [, tick] = useState(0)
  const location = activityLocation(state)
  const [choice, pick] = useState<boolean>()
  useEffect(() => {
    pick(undefined)
  }, [location?.path.key, state.owner, defaultLocal])
  useEffect(() => {
    if (!state.activityUpdated || !state.signed) return
    const expires = activityExpiry(state)
    if (!(expires > Date.now())) return
    const id = window.setTimeout(() => tick((t) => t + 1), expires - Date.now() + 10)
    return () => clearTimeout(id)
  }, [state.activityUpdated, state.signed, state.expires, state.activity?.mintedAt])
  const scoped = !!location && (choice ?? defaultLocal)
  return { location, scoped, pick }
}

export function ActivityScope({
  value,
  change,
}: {
  value: ReturnType<typeof useActivityScope>
  change?: () => void
}) {
  const { location, scoped, pick } = value
  if (!location) return null
  function set(local: boolean) {
    pick(local)
    change?.()
  }
  return (
    <div className="activity-scope" role="group" aria-label="攻略搜索范围">
      <button
        type="button"
        aria-pressed={scoped}
        onClick={() => set(true)}
        title={'仅搜索 ' + location.path.name + ' 及相关解谜和原作'}
      >
        <Radio size={14} />
        <span>本关 · {location.path.name}</span>
      </button>
      <button type="button" aria-pressed={!scoped} onClick={() => set(false)}>
        全库
      </button>
    </div>
  )
}

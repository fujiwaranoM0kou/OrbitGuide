import { useEffect, useState, useRef } from 'react'
import { rpc, type Data, type Item } from './core'
import { book, label, position, stepId } from './routeIndex'
import { hudLinks, type HudLink } from './HudSources'
import type { activityLocation } from './semantic'
type Location = ReturnType<typeof activityLocation>
type Pin = { key: string; step: number }
export type Feed = {
  reduce?: boolean
  canMark?: boolean
  links?: HudLink[]
  point?: string
  key?: string
  route?: string
  category?: string
  source: string
  title?: string
  body: string
  cue?: string
  index?: number
  steps?: string[]
  checks?: boolean[]
  next?: string
  objective?: string
}

export function panelFeed(data: Data, live: Location, pin?: Pin, manual?: string, guides: Item[] = []): Feed {
  const path = pin ? book[pin.key] : data.autoRoute ? live?.path : undefined
  if (!path) return { source: '未固定关卡', body: '在副本导航选择攻略，再点「固定浮窗」。' }
  const { steps } = path
  const linked = !pin && live?.jump != null && manual !== live.key
  const saved = data.progress['path-' + path.key] != null
  const hasStep = pin || linked || saved
  const index = pin?.step ?? (linked ? live.jump! : position(path, data))
  const objective = hasStep ? steps[index] : undefined
  const summary = (v: typeof objective) => v?.mission || v?.text.split(/[。\n]/)[0].slice(0, 42)
  return {
    links: hudLinks(path, objective, guides),
    key: path.key,
    point: objective ? stepId(path, objective) : undefined,
    route: path.name,
    category: path.category,
    source: pin ? '手动固定' : linked ? '任务名匹配' : objective ? '阅读位置' : '活动匹配',
    title: objective?.mission || (objective ? label(objective) : path.name),
    objective: objective?.objective,
    body:
      objective?.text ||
      (steps.length ? '按编辑热键，点击进度条选择当前阶段。' : path.description || '打开小窗查看相关原作。'),
    cue: objective ? data.cues[stepId(path, objective)] : undefined,
    index: objective ? index : -1,
    steps: steps.map((s) => label(s) + ' ' + summary(s)),
    checks: steps.map((s) => data.checks.includes(stepId(path, s))),
    next: objective ? summary(steps[index + 1]) : undefined,
  }
}

export function useHudFeed(
  mini: boolean,
  owner: string,
  data: Data,
  live: Location,
  active: Item | undefined,
  step: number,
  apply: (key: string, n: number) => void,
  guides: Item[] = [],
  setChecks?: (checks: string[]) => Promise<void>,
) {
  const [pin, setPin] = useState<Pin>()
  const [manual, setManual] = useState('')
  const [enabled, start] = useState(false)
  const priorProgress = useRef(data.progress)
  useEffect(() => {
    const last = priorProgress.current
    priorProgress.current = data.progress
    if (!pin) return
    const id = 'path-' + pin.key
    if (last[id] !== data.progress[id] && data.progress[id] != null) {
      const next = position(book[pin.key], data)
      if (next !== pin.step) setPin({ ...pin, step: next })
    }
  }, [pin, data.progress])
  const content = panelFeed(data, live, pin, manual, mini && enabled ? guides : [])
  content.reduce = data.reduce
  content.canMark = !!setChecks && !!content.point
  const signature = JSON.stringify(content)
  useEffect(() => {
    if (!enabled || !mini) return
    void rpc('panels', { op: 'content', content, owner })
  }, [signature, enabled, owner, mini])
  useEffect(() => {
    setManual('')
  }, [live?.key])
  return (cmd: { op: string; pin?: Pin; index?: number; point?: string }) => {
    if (!mini) return
    if (cmd.op === 'clear') {
      start(false)
      setManual('')
      setPin(undefined)
      return
    }
    if (cmd.op === 'pin' && cmd.pin && Object.hasOwn(book, cmd.pin.key)) {
      const { key, step: i } = cmd.pin
      setPin({ key, step: Math.max(0, Math.min(book[key].steps.length - 1, Number.isInteger(i) ? i : 0)) })
      start(true)
    } else if (cmd.op === 'widgets' || cmd.op === 'hudEdit') {
      start(true)
      if (!pin && active?.route && (!live || !data.autoRoute)) setPin({ key: active.route, step })
    } else if (
      cmd.op === 'mark' &&
      content.point &&
      setChecks &&
      cmd.point === content.point &&
      cmd.index === content.index
    ) {
      const id = content.point
      void setChecks(
        data.checks.includes(id) ? data.checks.filter((k) => k !== id) : [...data.checks, id],
      ).catch(() => {})
    } else if (cmd.op === 'follow') {
      setPin(undefined)
      setManual('')
    } else if (['prev', 'next', 'step'].includes(cmd.op)) {
      const path = pin ? book[pin.key] : live?.path
      if (!path?.steps.length || (!pin && !data.autoRoute)) return
      const n = cmd.op === 'step' ? cmd.index : (content.index ?? -1) + (cmd.op === 'prev' ? -1 : 1)
      if (n == null || !Number.isInteger(n) || n < 0 || n >= path.steps.length) return
      if (pin) setPin({ ...pin, step: n })
      else setManual(live!.key)
      apply(path.key, n)
    }
  }
}

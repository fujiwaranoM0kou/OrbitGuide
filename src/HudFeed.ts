import { useEffect, useState } from 'react'
import { rpc, type Data, type Item } from './core'
import { book, label, position, stepId } from './routeIndex'
import { hudLinks, type HudLink } from './HudSources'
import type { activityLocation } from './semantic'
type Location = ReturnType<typeof activityLocation>
type Pin = { key: string; step: number }
export type Feed = {
  canUndo?: boolean
  context?: string
  candidates?: number[]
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

export function panelFeed(
  data: Data,
  live: Location,
  pin?: Pin,
  manual?: string,
  guides: Item[] = [],
  held?: number,
): Feed {
  const path = pin ? book[pin.key] : data.autoRoute ? live?.path : undefined
  if (!path) return { source: '未固定关卡', body: '在副本导航选择攻略，再点「固定浮窗」。' }
  const { steps } = path
  const conflict = !pin && live?.conflict
  const linked = !pin && !conflict && live?.jump != null && manual !== live.key
  const saved = data.progress['path-' + path.key] != null
  const index =
    pin?.step ?? (conflict ? (held ?? -1) : linked ? live.jump! : saved ? position(path, data) : -1)
  const objective = steps[index]
  const candidates = conflict
    ? [...new Set([...live.evidence.map((e) => e.i), ...live.missionMatches])].slice(0, 2)
    : undefined
  const summary = (v: typeof objective) => v?.mission || v?.text.split(/[。\n]/)[0].slice(0, 42)
  return {
    links: hudLinks(path, objective, guides),
    key: path.key,
    point: objective ? stepId(path, objective) : undefined,
    route: path.name,
    category: path.category,
    candidates,
    source: pin
      ? pin.step < 0
        ? '暂停跟随'
        : '手动固定'
      : conflict
        ? '任务待确认'
        : linked
          ? live?.origin || '任务名匹配'
          : objective
            ? '阅读位置'
            : '活动匹配',
    title: objective?.mission || (objective ? label(objective) : path.name),
    objective: objective?.objective,
    body:
      objective?.text ||
      (conflict ? '任务目标存在冲突，等待手动确认。' : '') ||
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
  const [previous, remember] = useState<Pin | null>()
  const [enabled, start] = useState(false)
  const run = data.autoRoute ? (live?.sessionKey ?? '') : ''
  const [last, snapshot] = useState<{ owner: string; run: string; shown?: Pin; key?: string }>()
  const same = last?.owner === owner && last.run === run
  const held = same && last.shown?.key === live?.path.key ? last.shown : undefined
  const content = panelFeed(data, live, pin, undefined, mini && enabled ? guides : [], held?.step)
  const shown = content.key ? { key: content.key, step: content.index ?? -1 } : undefined
  content.context = JSON.stringify([
    owner,
    run,
    content.key,
    content.index,
    content.source,
    content.candidates,
  ])
  content.canUndo = same && previous !== undefined
  // Resolve the new snapshot before publishing any card to the native windows.
  if (
    mini &&
    enabled &&
    (!same || last.key !== live?.key || last.shown?.key !== shown?.key || last.shown?.step !== shown?.step)
  ) {
    if (last && !same) {
      remember(undefined)
      if (last.owner !== owner) setPin(undefined)
    } else if (!pin && held && live?.jump != null && live.key !== last?.key && held.step !== live.jump) {
      if (
        document.querySelector('.path-player iframe, .path-note-edit, .zoom') ||
        document.activeElement?.matches('input,textarea,[contenteditable=true]')
      )
        setPin(held)
      else remember(held)
    }
    snapshot({ owner, run, shown, key: live?.key })
  }
  content.reduce = data.reduce
  content.canMark = !!setChecks && !!content.point
  const signature = JSON.stringify(content)
  useEffect(() => {
    if (!enabled || !mini) return
    void rpc('panels', { op: 'content', content, owner })
  }, [signature, enabled, owner, mini])
  function fix(next: Pin) {
    // A null undo target restores automatic following. Undefined means no undo.
    remember(pin ?? null)
    setPin(next)
  }
  return (cmd: { op: string; pin?: Pin; index?: number; point?: string; context?: string }) => {
    if (!mini || (cmd.context && cmd.context !== content.context)) return
    if (cmd.op === 'clear') {
      start(false)
      snapshot(undefined)
      remember(undefined)
      setPin(undefined)
      return
    }
    if (cmd.op === 'pin' && cmd.pin && Object.hasOwn(book, cmd.pin.key)) {
      const { key, step: i } = cmd.pin
      fix({ key, step: Math.max(0, Math.min(book[key].steps.length - 1, Number.isInteger(i) ? i : 0)) })
      start(true)
    } else if (cmd.op === 'widgets' || cmd.op === 'hudEdit') {
      start(true)
      if (!pin && active?.route && (!live || !data.autoRoute)) fix({ key: active.route, step })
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
    } else if (cmd.op === 'undo' && content.canUndo) {
      setPin(previous ?? undefined)
      remember(undefined)
    } else if (cmd.op === 'follow') {
      setPin(undefined)
      remember(undefined)
    } else if (cmd.op === 'hold' && shown && !pin) {
      fix(shown)
    } else if (['prev', 'next', 'step'].includes(cmd.op)) {
      const path = pin ? book[pin.key] : live?.path
      if (!path?.steps.length || (!pin && !data.autoRoute)) return
      const n = cmd.op === 'step' ? cmd.index : (content.index ?? -1) + (cmd.op === 'prev' ? -1 : 1)
      if (n == null || !Number.isInteger(n) || n < 0 || n >= path.steps.length) return
      fix({ key: path.key, step: n })
      apply(path.key, n)
    }
  }
}

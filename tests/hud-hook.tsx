import { createRoot } from 'react-dom/client'
import { useHudFeed } from '../src/HudFeed'
import { empty } from '../src/core'
import { book } from '../src/routeIndex'

const root = createRoot(document.createElement('div'))
const path = Object.values(book).find((p) => p.category === '主线' && p.steps.length > 5)!
window.writes = []
function Probe({ run, jump }) {
  const live = run
    ? {
        sessionKey: run,
        key: run + '/' + jump,
        path,
        jump: jump < 0 ? undefined : jump,
        conflict: jump < 0,
        origin: '任务目标匹配',
        evidence: [{ i: 1 }, { i: 3 }],
        missionMatches: [4],
      }
    : undefined
  window.control = useHudFeed(
    true,
    'local',
    empty,
    live,
    undefined,
    0,
    (...args) => window.writes.push(args),
    [],
    async (checks) => window.writes.push(checks),
  )
  return null
}
window.matchHud = (run, jump) => root.render(<Probe run={run} jump={jump} />)
window.matchHud('A/1', 1)

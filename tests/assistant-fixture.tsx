import { createRoot } from 'react-dom/client'
import { GuideAssistant } from '../src/GuideAssistant'
import { Connection, initial } from '../src/Account'
import { empty, type Item } from '../src/core'
import { AppCtx, type Ctx } from '../src/ui'
import { extra, book } from '../src/routeIndex'
import articles from '../src/data/articles.json'
import videos from '../src/data/videos.json'
import '../src/style.css'
import '../src/orbit.css'

const flags = new URLSearchParams(location.search)
const mini = flags.has('mini')
document.body.classList.toggle('mini', mini)
declare global {
  interface Window {
    requests: unknown[]
    opened?: Item
  }
}
const guides = [...articles, ...videos, ...extra] as Item[]
const p = book['salvations-edge']
const session = flags.has('live')
  ? {
      ...initial,
      signed: true,
      activity: { hash: p.hashes[0], name: p.name },
      activityUpdated: new Date(Date.now() - 157000).toISOString(),
    }
  : initial
window.requests = []
window.pywebview = {
  api: {
    rpc: async (action, detail) => {
      if (action !== 'assistant') throw Error('Unexpected network action')
      if ((detail as { action: string }).action === 'state')
        return { enabled: true, model: 'mock', terms: [p.name, '机制'] }
      window.requests.push(detail)
      return { picks: [{ id: 'vg-106923', quote: '老四机制解析' }], usage: [30, 12] }
    },
  },
}
function unexpected(): never {
  throw Error('Unexpected action in assistant test')
}
const ctx: Ctx = {
  mini,
  guides,
  all: guides,
  atlas: [],
  shops: [],
  market: { busy: false, error: '' },
  refresh: unexpected,
  page: 'assistant',
  shop: '',
  shopQuery: '',
  setShop: unexpected,
  nav: unexpected,
  edit: unexpected,
  overlay: unexpected,
  save: unexpected,
  toast: unexpected,
  keyError: '',
  step: 0,
  setStep: unexpected,
  back: unexpected,
  data: { ...empty, progress: { 'path-salvations-edge': 3 } },
  open: (t: Item) => {
    window.opened = t
  },
}
createRoot(document.getElementById('root')!).render(
  <Connection.Provider value={{ state: session, run: async () => false }}>
    <AppCtx.Provider value={ctx}>
      <div className="shell">
        <div className="stage">
          <main>
            <div className="bounds">
              <GuideAssistant />
            </div>
          </main>
        </div>
      </div>
    </AppCtx.Provider>
  </Connection.Provider>,
)

import { withEnemyTerms } from './enemyTerms'
import { applyField } from './fieldIndex'
import {
  Component,
  lazy,
  Suspense,
  type ReactNode,
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  useMemo,
  useDeferredValue,
} from 'react'
import { createRoot } from 'react-dom/client'
import {
  MousePointerClick,
  LockKeyhole,
  Search,
  X,
  Minus,
  Square,
  Compass,
  Waypoints,
  Route,
  Store,
  LibraryBig,
  Swords,
  Map,
  FlaskConical,
  Bookmark,
  Settings2,
  History,
  PictureInPicture2,
  Orbit,
  UserRound,
  Vault,
  Keyboard,
  ArrowLeft,
  CloudCheck,
  CloudOff,
  PanelsTopLeft,
  MessageCircleQuestion,
  Globe2,
  ScanText,
  ScanSearch,
  Braces,
} from 'lucide-react'
import {
  type Item,
  type Data,
  type MarketState,
  defaults,
  empty,
  names,
  safeShops,
  rpc,
  shopItems,
  publishedOrder,
  findGuide,
  warm,
} from './core'
import { AppCtx, Keys, Row, Title, Empty, LinkBtn, useApp } from './ui'
import { Home, MarketPage } from './Home'
const Services = lazy(() => import('./Services').then((m) => ({ default: m.Services })))
import { useHudFeed } from './HudFeed'
import { GuideAssistant } from './GuideAssistant'
import { ActivityScope, useActivityScope } from './ActivityScope'
import { semanticSearch, recommendGuides, lookupGuides } from './semantic'
const VaultPage = lazy(() => import('./Vault').then((m) => ({ default: m.VaultPage })))
import { Library, Editor, Reader } from './Library'
const Workshop = lazy(() => import('./Workshop').then((m) => ({ default: m.Workshop })))
import { AccountPage, Connection, LiveGuide, initial, type Session } from './Account'
import articles from './data/articles.json'
import clips from './data/videos.json'
const World = lazy(() => import('./World').then((m) => ({ default: m.World })))
const ApiCenter = lazy(() => import('./ApiCenter').then((m) => ({ default: m.ApiCenter })))
const Discovery = lazy(() => import('./Discovery').then((m) => ({ default: m.Discovery })))
import './sources.css'
import { localIndex } from './definitions'
import atlasUrl from './data/atlas.json?url'
import 'animate.css'
import { RouteBook, RouteReader, QuickPaths } from './RouteBook'
import { pathsAsItems, extra, stepCount, resultsFor, card } from './routeIndex'
import './style.css'
import './routes.css'
import './orbit.css'
const Lens = lazy(() => import('./Lens').then((m) => ({ default: m.Lens })))
const Journey = lazy(() => import('./Journey').then((m) => ({ default: m.Journey })))
import './system.css'

const standard = ([...articles, ...clips, ...extra] as unknown as Item[])
  .map((t) => ({
    ...t,
    summary: [t.author, t.sourceName, t.published].filter(Boolean).join(' · '),
    aliases: [...(t.aliases || []), t.author || '', t.sourceName || ''],
    videos: t.video ? [{ url: t.video, title: t.title }] : [],
  }))
  .sort(publishedOrder)
const navItems = {
  home: Compass,
  journey: Waypoints,
  assistant: MessageCircleQuestion,
  guardian: UserRound,
  vault: Vault,
  shop: Store,
  world: Globe2,
  build: Swords,
  guide: Map,
  routes: Route,
  discovery: ScanSearch,
  lens: ScanText,
  atlas: LibraryBig,
  lab: FlaskConical,
  fav: Bookmark,
  recent: History,
  api: Braces,
  services: PanelsTopLeft,
  settings: Settings2,
}
const keyLabels = {
  widgets: '战斗浮窗 · 显示或隐藏',
  hudEdit: '战斗浮窗 · 编辑或锁定',
  assistant: '打开小窗攻略助手',
  toggle: '显示或隐藏小窗',
  search: '小窗快速搜索',
  lock: '锁定小窗并让鼠标穿透',
  prev: '攻略上一步',
  next: '攻略下一步',
}
import { HudSettings } from './HudSettings'
function Settings({ owner }: { owner: string }) {
  const { data, save, toast, keyError } = useApp()
  const [capture, set] = useState('')
  useEffect(() => {
    function record(e: KeyboardEvent) {
      if (!capture) return
      e.stopPropagation()
      e.preventDefault()
      if (e.key === 'Escape') return set('')
      if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return
      const c = e.code.replace(/^(Key|Digit|Arrow)/, '')
      if (
        (!e.ctrlKey && !e.altKey) ||
        e.metaKey ||
        !/^([A-Z0-9]|Left|Right|Up|Down|PageUp|PageDown|Home|End|F([1-9]|10|11))$/.test(c)
      )
        return toast('请用 Alt 或 Ctrl 加字母、数字、翻页键或 F1–F11')
      const v = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', c].filter(Boolean).join('+')
      if (Object.entries(data.keys).some(([k, val]) => k !== capture && val === v))
        return toast('按键重复，请换一个组合')
      void save('keys', { ...data.keys, [capture]: v }).catch(() => {})
      set('')
    }
    window.addEventListener('keydown', record, true)
    return () => window.removeEventListener('keydown', record, true)
  }, [capture, data.keys])
  return (
    <>
      <Title page="settings" description="窗口与快捷键保存在当前 Windows 用户下。" />
      <div className="settings panel">
        <div className="split">
          <h2>战斗浮窗</h2>
          <div className="actions">
            {(
              [
                ['widgets', '显示 / 隐藏'],
                ['hudEdit', '编辑 / 锁定'],
                ['reset', '重置布局'],
              ] as const
            ).map(([op, label]) => (
              <button
                key={op}
                className="btn"
                onClick={async () => {
                  if (!window.pywebview) return toast('请使用 Windows 版')
                  const error = await rpc('panels', { op })
                  if (error) toast(error)
                  else if (op === 'reset') {
                    window.dispatchEvent(new Event('orbitHudLayout'))
                    toast('已恢复默认布局')
                  }
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <p>编辑时拖动标题移动组件，滚轮缩放，Shift + 滚轮调整透明度。点击进度条选关，锁定后鼠标穿透。</p>
        <HudSettings owner={owner} />
      </div>
      <div className="settings panel">
        <div className="split">
          <h2>
            <Keyboard />
            快捷键
          </h2>
          <button
            className="btn"
            onClick={() => {
              set('')
              void save('keys', defaults).catch(() => {})
            }}
          >
            恢复默认
          </button>
        </div>
        <p>点击按键后输入新组合，Esc 取消。主窗口用 Ctrl + K 搜索。小窗置顶时，可从游戏中直接翻页。</p>
        {keyError && <p className="warn">{keyError}</p>}
        {Object.entries(keyLabels).map(([k, v]) => (
          <div key={k} className="option">
            {v}
            <button className="btn" onClick={() => set(capture === k ? '' : k)}>
              {capture === k ? '按下新组合…' : <Keys value={data.keys[k as keyof typeof defaults]} />}
            </button>
          </div>
        ))}
        <h2>活动跟随</h2>
        <p>
          登录后在「我的守护者」开启自动匹配。活动与任务目标来自
          Bungie。目标识别只处理手选文件，不会捕获游戏画面。
        </p>
        {(
          [
            ['autoRoute', '活动变化时切换小窗攻略'],
            ['localSearch', '搜索默认限定在当前关卡'],
            ['localVision', '允许本机识别手选图片和录像中的文字'],
          ] as const
        ).map(([key, title]) => (
          <div key={key} className="option">
            {title}
            <button
              aria-label={title}
              role="switch"
              aria-checked={data[key]}
              className={'toggle ' + (data[key] ? 'on' : '')}
              onClick={() => save(key, !data[key])}
            >
              <i />
            </button>
          </div>
        ))}
        <p>
          小窗在显示时跟随。手动打开其他内容、搜索或播放视频会暂停跳转。可按小窗标题栏的「恢复跟随」返回。搜索时点「全库」即可扩大范围。
        </p>
        <div className="option">
          鼠标穿透时的不透明度
          <select value={data.opacity} onChange={(e) => save('opacity', Number(e.target.value))}>
            {[50, 65, 75, 86, 95, 100].map((v) => (
              <option key={v} value={v}>
                {v}%
              </option>
            ))}
          </select>
        </div>
        <div className="option">
          小窗正文字号
          <select value={data.scale} onChange={(e) => save('scale', Number(e.target.value))}>
            {[1, 1.125, 1.25, 1.5].map((s) => (
              <option key={s} value={s}>
                {16 * s} px
              </option>
            ))}
          </select>
        </div>
        <div className="option">
          减少动态效果
          <button
            role="switch"
            aria-checked={data.reduce}
            className={'toggle ' + (data.reduce ? 'on' : '')}
            onClick={() => save('reduce', !data.reduce)}
          >
            <i />
          </button>
        </div>
      </div>
      <div className="panel">
        <h2>关于星轨</h2>
        <p>
          Orbit 5.0.0 ·
          非官方的个人学习工具。使用窗口化或无边框全屏，独占全屏可能遮挡小窗。软件不接触游戏进程。小窗会获取键盘焦点，可按锁定键保留画面并将鼠标和焦点还给游戏，再按一次解锁。
        </p>
        <p>
          个人商店只显示 Bungie 返回的角色商品。图文和视频均链接原站，个人 Tier
          仅保存在本机。图鉴使用本地简中静态清单，图标按需联网加载。游戏数据、插画和图标版权归 Bungie, Inc.
          所有。本工具与 Bungie 无隶属或背书关系。
        </p>
        <LinkBtn url="https://help.bungie.net/hc/en-us/articles/360049199891-Destiny-2-PC-and-Third-Party-Application-Feature-Compatibility">
          Bungie 第三方软件说明
        </LinkBtn>
        <LinkBtn url="https://lucide.dev/icons/orbit">标志与图标 · Lucide</LinkBtn>
        <LinkBtn url="https://animate.style/">动效 · Animate.css</LinkBtn>
      </div>
    </>
  )
}
type Boot = { owner?: string; data: Partial<Data>; mini: boolean; keyError: string }
function Main({ boot }: { boot: Boot }) {
  const [data, update] = useState({ ...empty, ...boot.data, keys: { ...defaults, ...boot.data.keys } })
  const [owner, setOwner] = useState(boot.owner || 'local')
  const [keyError, keyErr] = useState(boot.keyError)
  const mini = boot.mini
  const [session, setSession] = useState<Session>(initial)
  const revision = useRef(0),
    marketRevision = useRef(0)
  async function account() {
    if (!window.pywebview) return
    const requested = ++revision.current
    try {
      const next = await rpc('account')
      if (next && requested === revision.current) setSession(next)
    } catch {
      if (requested === revision.current) setSession({ ...initial, error: '暂时无法读取本机连接状态。' })
    }
  }
  async function run(action: string, value?: unknown) {
    if (!window.pywebview) {
      toast('请在 Windows 版本中使用 Bungie 登录。')
      return false
    }
    try {
      const error = await rpc('bungie', { action, value })
      if (error) {
        toast(error)
        return false
      }
      await account()
      return true
    } catch {
      toast('连接操作失败，请重试。')
      return false
    }
  }
  const [atlas, load] = useState<Item[]>([])
  const [market, setMarket] = useState<MarketState>({ busy: true, error: '' })
  const [page, pageTo] = useState('home'),
    [shop, setShop] = useState('xur')
  const [locked, lock] = useState(false),
    [shopQuery, focusStock] = useState('')
  const [ownedHash, setOwnedHash] = useState<number>()
  const [detail, setDetail] = useState(''),
    [step, stepTo] = useState(0)
  const trail = useRef<string[]>([])
  const [editing, editTo] = useState<Item>()
  const [finding, find] = useState(mini),
    [q, query] = useState('')
  const [choice, select] = useState(0)
  const [note, alert] = useState('')
  const [miniTab, switchTo] = useState('推荐')
  const [version, tick] = useState(0)
  const timer = useRef<number>(0),
    main = useRef<HTMLElement>(null),
    bar = useRef<HTMLInputElement>(null),
    scroll = useRef(0)
  const [managed, adopt] = useState<Item[]>([])
  useEffect(() => {
    if (!window.pywebview) return
    let alive = true,
      serial = 0,
      previous = ''
    async function syncLibrary() {
      const revision = ++serial
      try {
        const rows = await rpc('weekly', { action: 'library' })
        if (!alive || revision !== serial || !Array.isArray(rows)) return
        const value = JSON.stringify(rows)
        if (value !== previous) {
          previous = value
          adopt(rows)
          document.body.dataset.weeklyCount = String(rows.length)
        }
      } catch {
        if (alive) toast('暂时无法同步每周攻略库')
      }
    }
    void syncLibrary()
    const id = window.setInterval(syncLibrary, mini ? 5000 : 12000)
    window.addEventListener('orbitLibrary', syncLibrary)
    return () => {
      alive = false
      clearInterval(id)
      window.removeEventListener('orbitLibrary', syncLibrary)
    }
  }, [mini])
  const guides = useMemo(() => {
    const table = new globalThis.Map<string, Item>([...standard, ...data.custom].map((v) => [v.id, v]))
    for (const row of managed) {
      const prev = table.get(row.id)
      table.set(
        row.id,
        prev
          ? {
              ...prev,
              assignments: [...new Set([...(prev.assignments || []), ...(row.assignments || [])])],
              pointers: row.pointers,
              tags: [...new Set([...prev.tags, ...row.tags])],
            }
          : row,
      )
    }
    return [...table.values()].sort(publishedOrder)
  }, [managed, data.custom])
  const shops = useMemo(() => safeShops(market.market), [market.market, version])
  const all = useMemo(
    () => [...pathsAsItems, ...guides, ...shopItems(shops), ...atlas],
    [guides, atlas, shops],
  )
  const active = all.find((t) => t.id === detail)
  const scope = useActivityScope(session, data.localSearch)
  const location = scope.location
  const local = scope.scoped ? location?.path : undefined
  const hudControl = useHudFeed(
    mini,
    owner,
    data,
    location,
    active,
    step,
    (key, n) => {
      const id = 'path-' + key
      if (detail === id) stepTo(n)
      void save('progress', { ...data.progress, [id]: n })
    },
    guides,
    (checks) => save('checks', checks),
  )
  const [tracking, track] = useState(false)
  const [shown, reveal] = useState(false)
  const lastRoute = useRef('')
  const term = useDeferredValue(q)
  useEffect(() => {
    select(0)
  }, [scope.scoped, location?.key])
  useEffect(() => {
    if (!mini || !tracking || !shown || !data.autoRoute) return
    const key = location?.key || ''
    if (lastRoute.current === key) return
    if (
      document.querySelector('.path-player iframe, .path-note-edit, .zoom') ||
      document.activeElement?.matches('input,textarea,[contenteditable=true]')
    ) {
      track(false)
      return
    }
    if (
      location &&
      active?.route === location.path.key &&
      (location.conflict ||
        (location.jump == null &&
          lastRoute.current.startsWith(location.sessionKey + '/') &&
          !lastRoute.current.endsWith('/route')))
    ) {
      track(false)
      return
    }
    lastRoute.current = key
    trail.current = []
    if (!location) {
      setDetail('')
      stepTo(0)
      switchTo('推荐')
      return
    }
    const { item, jump } = location
    setDetail(item.id)
    setOwnedHash(undefined)
    stepTo(jump ?? (location.path.category === '主线' ? 0 : (data.progress[item.id] ?? 0)))
    main.current?.scrollTo(0, 0)
  }, [mini, tracking, shown, data.autoRoute, location?.key])
  function followLocation() {
    nav('home')
    switchTo('推荐')
    lastRoute.current = ''
    track(true)
  }
  const primary = useMemo(() => {
    const favs = (miniTab === '收藏' ? data.favs : miniTab === '最近' ? data.recent : [])
      .map((id) => all.find((t) => t.id === id))
      .filter((v) => !!v)
    const ids =
      mini && miniTab !== '推荐'
        ? favs
        : [
            ...recommendGuides(guides, session, data, 2),
            ...data.recent.slice(0, 3).map((id) => all.find((t) => t.id === id)),
            ...['new-light', 'vault-of-glass', 'prophecy', 'deep-stone-crypt'].map((topic) =>
              findGuide(guides, topic, data.tiers),
            ),
            ...guides.filter((g) => g.kind === 'build').slice(0, 3),
          ].filter((v) => !!v)
    return [...new globalThis.Map(ids.map((t) => [t.id, t])).values()]
  }, [all, miniTab, data, guides, session, version])
  const hits = useMemo(() => {
    if (local) {
      if (!term.trim()) return recommendGuides(guides, session, data, 18)
      return lookupGuides(guides, term, data, session, 60, local).hits.map((h) => h.item)
    }
    if (!term.trim()) return primary
    const list = resultsFor(term, all, data.favs)
    if (term.trim().length < 2) return list
    const more = semanticSearch(guides, term, data, location ? undefined : session, 6)
    const seen = new Set<string>()
    return [...list.slice(0, 3), ...more, ...list.slice(3)]
      .filter((v) => {
        const key = v.route ? v.route + '#' + (v.jump ?? '') : v.id
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
      .slice(0, 60)
  }, [primary, all, term, data, guides, session, local, location?.key])
  function toast(text: string) {
    alert(text)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => alert(''), 3200)
  }
  const writes = useRef(Promise.resolve())
  async function save<K extends keyof Data>(key: K, value: Data[K]) {
    if (key !== 'keys') update((d) => ({ ...d, [key]: value }))
    const tx = writes.current.then(async () => {
      if (window.pywebview) {
        const error = await rpc('save', { key, value, owner })
        if (error) throw Error(error)
      } else localStorage.setItem('orbit.' + key, JSON.stringify(value))
      if (key === 'keys') {
        keyErr('')
        update((d) => ({ ...d, keys: value as Data['keys'] }))
      }
    })
    writes.current = tx.catch((err) => toast(err.message || '本地保存失败'))
    return tx
  }
  const worker = useRef(0)
  async function sync(force = false) {
    const current = ++marketRevision.current
    clearTimeout(worker.current)
    if (force) setMarket((m) => ({ ...m, busy: true }))
    try {
      const value: MarketState = window.pywebview
        ? await rpc(force ? 'refresh' : 'market')
        : { busy: false, error: '请在 Windows 客户端连接 Bungie。' }
      if (current !== marketRevision.current) return
      setMarket(value)
      let delay = value.busy ? 1200 : 45000
      if (!mini && !value.busy && value.market) {
        const left = Math.min(...value.market.shops.map((s) => Date.parse(s.expiresAt) - Date.now()))
        if (left > 0 && left < delay) delay = left + 400
        if (
          left <= 0 &&
          !force &&
          Date.now() - Date.parse(value.market.updatedAt) > 30000 &&
          window.pywebview
        ) {
          void sync(true)
          return
        }
      }
      worker.current = window.setTimeout(() => sync(), delay)
    } catch {
      if (current !== marketRevision.current) return
      setMarket({ busy: false, error: '无法取得商店清单' })
      worker.current = window.setTimeout(() => sync(), 60000)
    }
  }
  useEffect(() => {
    document.body.classList.toggle('mini', mini)
    void localIndex('atlas.json', atlasUrl)
      .then((items: Item[]) => {
        items = withEnemyTerms(items)
        load(items)
        document.body.dataset.atlas = String(items.length)
        warm(items)
      })
      .catch(() => toast('图鉴加载失败，请重新启动应用'))
    warm(standard)
    void account()
    void sync()
    if (keyError) toast(keyError + '，请到偏好设置更换')
    const id = setInterval(() => tick((i) => i + 1), 15000)
    return () => {
      clearInterval(id)
      clearTimeout(worker.current)
    }
  }, [])
  useEffect(() => {
    document.body.classList.toggle('reduce', data.reduce)
    document.body.style.setProperty('--read', String(data.scale * 16) + 'px')
  }, [data.reduce, data.scale])
  const pendingFocus = useRef(0)
  function dismiss() {
    cancelAnimationFrame(pendingFocus.current)
    find(mini)
    query('')
    select(0)
    bar.current?.blur()
  }
  const [lookup, scopeLookup] = useState('')
  function nav(s: string) {
    track(false)
    if (s.startsWith('discover-')) {
      scopeLookup(s.slice(9))
      s = 'discovery'
    } else scopeLookup('')
    trail.current = []
    dismiss()
    setDetail('')
    focusStock('')
    if (s === 'weekly') {
      setShop('weekly')
      s = 'shop'
    }
    pageTo(s)
    scroll.current = 0
    main.current?.scrollTo(0, 0)
  }
  function back() {
    track(false)
    const prev = trail.current.pop()
    if (prev) {
      setDetail(prev)
      stepTo(data.progress[prev] ?? 0)
      return
    }
    setDetail('')
    dismiss()
    if (mini && page !== 'routes' && page !== 'puzzles' && page !== 'assistant') {
      pageTo('home')
      switchTo('最近')
    }
  }
  function open(t: Item, itemHash?: number) {
    track(false)
    dismiss()
    if (t.kind === 'shop') {
      setShop(t.shopId || 'xur')
      nav('shop')
      if (t.id.startsWith('stock-')) focusStock(t.title)
      return
    }
    if (!active) scroll.current = main.current?.scrollTop || 0
    const id = t.route ? card[t.route].id : t.id
    if (active?.route && id !== active.id && (mini ? !q : !finding)) {
      if (trail.current[trail.current.length - 1] === id) trail.current.pop()
      else trail.current = [...trail.current.slice(-8), active.id]
    } else if (id !== active?.id) trail.current = []
    setDetail(id)
    setOwnedHash(itemHash)
    stepTo(t.jump ?? data.progress[id] ?? 0)
    if (t.jump != null) void save('progress', { ...data.progress, [id]: t.jump })
    void save('recent', [id, ...data.recent.filter((i) => i !== id)].slice(0, 45))
  }
  function overlay(id?: string) {
    if (window.pywebview) void rpc(id ? 'open' : 'toggle', id)
    else
      window.open('./?mini=1' + (id ? '&id=' + encodeURIComponent(id) : ''), '_blank', 'width=416,height=630')
  }
  function showSearch() {
    if (mini) {
      nav('home')
      switchTo('推荐')
    }
    find(true)
    query('')
    select(0)
    cancelAnimationFrame(pendingFocus.current)
    pendingFocus.current = requestAnimationFrame(() => bar.current?.focus())
  }
  function setStep(n: number) {
    if (!active || !stepCount(active)) return
    const next = Math.min(stepCount(active) - 1, Math.max(0, n))
    stepTo(next)
    void save('progress', { ...data.progress, [active.id]: next })
  }
  useLayoutEffect(() => {
    main.current?.scrollTo(0, detail ? 0 : scroll.current)
  }, [detail, page])
  useLayoutEffect(() => {
    window.orbitEvent = (action: string, arg?: any) => {
      if (mini && ['toggle', 'search', 'assistant', 'open'].includes(action)) reveal(true)
      if (action === 'open') {
        const [requested, index] = typeof arg === 'string' ? arg.split('#jump-') : []
        const t = all.find((v) => v.id === requested)
        const n = Number(index)
        if (t) open(t.route && Number.isInteger(n) && n >= 0 && n < stepCount(t) ? { ...t, jump: n } : t)
        else showSearch()
      }
      if (action === 'assistant') {
        nav('assistant')
        requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.ga-field input')?.focus())
      }
      if (action === 'search') showSearch()
      if (action === 'toggle' && mini && !active && !q && page === 'home') {
        if (data.autoRoute && session.follow && session.signed) followLocation()
        else showSearch()
      }
      if (action === 'hudControl') hudControl(arg)
      if (action === 'reloadData') {
        hudControl({ op: 'clear' })
        track(false)
        lastRoute.current = ''
        void rpc('boot').then((b: Boot) => {
          setOwner(b.owner || 'local')
          update({ ...empty, ...b.data, keys: { ...defaults, ...b.data.keys } })
          keyErr(b.keyError)
          setDetail('')
          editTo(undefined)
          window.dispatchEvent(new Event('orbitLibrary'))
          void account()
          void sync()
        })
      }
      if (action === 'account') {
        void account()
        void sync()
      }
      if (action === 'next' || action === 'prev') setStep(step + (action === 'next' ? 1 : -1))
      if (action === 'lock') lock(!!arg)
      if (action === 'markets') void sync()
      if (action === 'pause') {
        reveal(false)
        window.dispatchEvent(new Event('orbitPause'))
      }
      if (action === 'sync' && arg === 'autoRoute') track(false)
      if (action === 'sync')
        void rpc('boot').then((b: Boot) => {
          keyErr(b.keyError)
          if (arg === 'progress' && active && main.current?.dataset.detail === active.id)
            stepTo(b.data.progress?.[active.id] ?? 0)
          update((d) => ({ ...d, [arg]: b.data[arg as keyof Data] }))
        })
    }
    const keydown = (e: KeyboardEvent) => {
      if (editing) {
        if (e.key === 'Escape') editTo(undefined)
        return
      }
      if (e.altKey && e.code === 'KeyJ' && !window.pywebview) {
        e.preventDefault()
        nav('assistant')
        return
      }
      if (window.pywebview && !mini && e.ctrlKey && e.shiftKey && e.code === 'KeyO' && !e.repeat) {
        e.preventDefault()
        nav('lens')
        return
      }
      if (e.ctrlKey && e.code === 'KeyK') {
        e.preventDefault()
        showSearch()
        return
      }
      if (e.key === 'Escape') {
        if (document.querySelector('.zoom')) {
          ;(document.querySelector('.zoom') as HTMLButtonElement).click()
          return
        }
        if (mini) {
          if (window.pywebview) void rpc('hide')
          else window.close()
        } else if (finding) dismiss()
        else if (active) back()
      }
      if (e.isComposing || !finding || (mini && (!!active || page !== 'home'))) return
      const i = choice + (e.key === 'ArrowUp' ? -1 : 1)
      if (['ArrowUp', 'ArrowDown'].includes(e.key) && hits.length) {
        e.preventDefault()
        const j = (i + hits.length) % hits.length
        select(j)
        document.querySelector('[data-row="' + j + '"]')?.scrollIntoView({ block: 'nearest' })
      }
      if (e.key === 'Enter' && hits[choice] && document.activeElement === bar.current) {
        e.preventDefault()
        open(hits[choice])
      }
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  })
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('id')
    if (id) window.orbitEvent?.('open', id)
  }, [])
  const searchBar = (
    <div className={'global input ' + (!mini && finding ? 'focus' : '')}>
      <Search size={19} />
      <input
        ref={bar}
        spellCheck={false}
        autoComplete="off"
        placeholder={mini ? '搜索攻略、装备、商店…' : '搜索攻略、武器、技能…'}
        value={q}
        onChange={(e) => {
          track(false)
          query(e.target.value)
          select(0)
          if (mini) main.current?.scrollTo(0, 0)
        }}
        onFocus={() => find(true)}
      />
      {q ? (
        <button
          onClick={() => {
            query('')
            select(0)
            bar.current?.focus()
          }}
        >
          <X size={16} />
        </button>
      ) : (
        !mini && <Keys value="Ctrl+K" />
      )}
    </div>
  )
  const results = (
    <div className="searchlist">
      <ActivityScope
        value={scope}
        change={() => {
          track(false)
          bar.current?.focus()
        }}
      />
      {!q && !location && <LiveGuide compact />}
      {mini && !local && !q && miniTab === '推荐' && <QuickPaths />}
      {mini && !local && !q ? (
        <div className="chips">
          {['推荐', '收藏', '最近'].map((s) => (
            <button
              key={s}
              className={miniTab === s ? 'active' : ''}
              onClick={() => {
                switchTo(s)
                select(0)
              }}
            >
              {s}
            </button>
          ))}
        </div>
      ) : (
        <small>
          {local
            ? (q ? '本关结果' : '本关攻略') + ' · 可切换到全库'
            : (q ? '匹配结果' : '快捷访问') + ' · 支持拼音、首字母和别名'}
        </small>
      )}
      {hits.map((t, i) => (
        <Row key={t.id + '#' + (t.jump ?? '')} t={t} selected={i === choice} idx={i} />
      ))}
      {hits.length === 0 && (
        <Empty>
          {local
            ? '本关没有匹配的攻略，请切换到全库搜索。'
            : q
              ? '没有找到匹配项，试试名称的前几个字。'
              : '暂无记录'}
        </Empty>
      )}
    </div>
  )
  const status = shops.some((s) => s.status === 'live')
  const context = {
    data,
    mini,
    all,
    guides,
    atlas,
    shops,
    market,
    refresh: () => sync(true),
    page,
    nav,
    shop,
    shopQuery,
    setShop: (s: string) => {
      focusStock('')
      setShop(s)
    },
    open,
    edit: (t?: Item) =>
      editTo(
        t || {
          kind: page === 'build' ? 'build' : 'guide',
          id: '',
          title: '',
          summary: '',
          tags: [],
          category: '',
        },
      ),
    overlay,
    save,
    toast,
    keyError,
    step,
    setStep,
    back,
  }
  return (
    <Connection.Provider value={{ state: session, run }}>
      <AppCtx.Provider value={context}>
        <div className={'shell ' + (mini ? 'compact' : '')}>
          {!mini && (
            <aside>
              <div className="brand pywebview-drag-region">
                <Orbit size={35} />
                <div>
                  星轨<small>ORBIT　5.0</small>
                </div>
              </div>
              <nav>
                {Object.entries(navItems).map(([k, G]) => (
                  <div key={k}>
                    {['guardian', 'build', 'fav', 'api'].includes(k) && <div className="divider" />}
                    <button
                      onClick={() => nav(k)}
                      className={page === k || (k === 'routes' && page === 'puzzles') ? 'active' : ''}
                    >
                      <G size={19} />
                      {names[k]}
                      {k === 'lens' && !!window.pywebview && (
                        <small className="navKey" title="Ctrl+Shift+O">
                          Ctrl ⇧ O
                        </small>
                      )}
                      {k === 'assistant' && <small className="navKey">{data.keys.assistant}</small>}
                      {k === 'fav' && data.favs.length > 0 && <small>{data.favs.length}</small>}
                      {k === 'settings' && keyError && <i className="alert" />}
                    </button>
                  </div>
                ))}
              </nav>
              <button className="hot" onClick={() => nav('shop')}>
                <div>
                  {status ? <CloudCheck size={17} /> : <CloudOff size={17} />}
                  {market.busy
                    ? '同步中'
                    : status
                      ? market.cached
                        ? '上次库存快照'
                        : '商店已同步'
                      : session.signed
                        ? '暂无角色商品'
                        : '尚未登录'}
                </div>
                <small>
                  {market.market
                    ? '更新于 ' +
                      new Date(market.market.updatedAt).toLocaleTimeString('zh-CN', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : '点击查看角色商店'}
                </small>
              </button>
            </aside>
          )}
          <div className="stage">
            {mini ? (
              <header className="pywebview-drag-region minihead">
                <Orbit />
                {locked ? (
                  '鼠标穿透 · ' + data.keys.lock + ' 解锁'
                ) : data.autoRoute && location ? (
                  <button
                    className="follow-location"
                    title={
                      tracking
                        ? '暂停自动切换 · ' + location.path.name
                        : '跟随当前活动 · ' + location.path.name
                    }
                    onClick={() => (tracking ? track(false) : followLocation())}
                  >
                    {tracking ? '跟随中 · ' + location.path.name : '恢复跟随'}
                  </button>
                ) : (
                  '星轨 · 速查'
                )}
                <div className="grow" />
                {!keyError && !!window.pywebview && (
                  <button title={'鼠标穿透 · ' + data.keys.lock} className="icon" onClick={() => rpc('lock')}>
                    {locked ? <LockKeyhole size={16} /> : <MousePointerClick size={16} />}
                  </button>
                )}
                <button
                  title={'攻略助手 · ' + data.keys.assistant}
                  className="icon"
                  onClick={() => nav('assistant')}
                >
                  <MessageCircleQuestion size={17} />
                </button>
                <button title="搜索" className="icon" onClick={showSearch}>
                  <Search size={16} />
                </button>
                <button
                  title="隐藏"
                  className="icon"
                  onClick={() => (window.pywebview ? rpc('hide') : window.close())}
                >
                  <X size={17} />
                </button>
              </header>
            ) : (
              <header
                onDoubleClick={(e) => {
                  if (e.target === e.currentTarget) void rpc('max')
                }}
                className="pywebview-drag-region"
              >
                {searchBar}
                <div className="grow pywebview-drag-region" />
                {session.signed && (
                  <button className="master-connect" onClick={() => nav('guardian')}>
                    <UserRound size={16} />
                    <span>
                      {session.accounts?.find((a) => a.id === session.selected)?.name || '我的守护者'}
                    </span>
                  </button>
                )}
                <button
                  className="quick askOrbit"
                  title={'攻略助手 · ' + data.keys.assistant}
                  onClick={() => nav('assistant')}
                >
                  <MessageCircleQuestion size={17} />
                  攻略助手
                </button>
                <button className="quick" title="打开置顶小窗" onClick={() => overlay()}>
                  <PictureInPicture2 size={18} />
                  游戏小窗
                  <Keys value={data.keys.toggle} />
                </button>
                <div className="frameBtns">
                  <button title="最小化" onClick={() => rpc('min')}>
                    <Minus size={16} />
                  </button>
                  <button title="最大化或还原" onClick={() => rpc('max')}>
                    <Square size={13} />
                  </button>
                  <button title="关闭窗口" className="close" onClick={() => rpc('close')}>
                    <X size={17} />
                  </button>
                </div>
                {finding && (
                  <>
                    <div className="dismiss" onMouseDown={dismiss} />
                    <div className="popover panel">{results}</div>
                  </>
                )}
              </header>
            )}
            {mini && !active && page === 'home' && searchBar}
            <main ref={main} data-detail={detail}>
              <PageGuard key={page + owner}>
                <Suspense
                  fallback={
                    <div className="bounds" role="status">
                      正在打开{names[page]}…
                    </div>
                  }
                >
                  <div className="bounds" hidden={!!active}>
                    {mini && page === 'home' ? (
                      results
                    ) : page === 'home' ? (
                      <>
                        <LiveGuide />
                        <Home />
                      </>
                    ) : page === 'journey' ? (
                      <Journey />
                    ) : page === 'assistant' ? (
                      <GuideAssistant />
                    ) : page === 'lens' ? (
                      <Lens key={owner} owner={owner} hidden={!!active} />
                    ) : page === 'services' ? (
                      <Services />
                    ) : page === 'guardian' ? (
                      <AccountPage />
                    ) : page === 'vault' ? (
                      <VaultPage key={session.selected} />
                    ) : page === 'world' ? (
                      <World key={String(session.configured)} />
                    ) : page === 'routes' || page === 'puzzles' ? (
                      <RouteBook />
                    ) : page === 'discovery' ? (
                      <Discovery key={lookup} lookup={lookup} />
                    ) : page === 'api' ? (
                      <ApiCenter
                        key={[session.selected, session.profile?.characterId, session.signed].join('-')}
                      />
                    ) : page === 'settings' ? (
                      <Settings owner={owner} />
                    ) : page === 'shop' ? (
                      <>
                        {mini && (
                          <button className="btn" onClick={() => nav('home')}>
                            <ArrowLeft size={15} />
                            返回
                          </button>
                        )}
                        <MarketPage />
                      </>
                    ) : page === 'lab' ? (
                      <Workshop />
                    ) : (
                      <Library />
                    )}
                  </div>
                </Suspense>
              </PageGuard>
              {active && (
                <div className="bounds enter" key={active.id}>
                  {active.route ? (
                    <RouteReader
                      t={active}
                      live={tracking && location?.item.id === active.id ? location : undefined}
                      pauseFollow={() => track(false)}
                    />
                  ) : (
                    <Reader t={active} ownedHash={ownedHash} />
                  )}
                </div>
              )}
            </main>
            {mini && (
              <footer>
                <span>
                  {stepCount(active)
                    ? step + 1 + '/' + stepCount(active) + ' · ' + data.keys.prev + ' / ' + data.keys.next
                    : '查找 ' + data.keys.search}
                </span>
                <span>隐藏 {data.keys.toggle}</span>
              </footer>
            )}
          </div>
        </div>
        {editing && <Editor item={editing} close={() => editTo(undefined)} />}
        {note && (
          <div className="toast" role="status">
            {note}
          </div>
        )}
      </AppCtx.Provider>
    </Connection.Provider>
  )
}
class PageGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch() {
    void rpc('services', { action: 'diagnostic' }).catch(() => {})
  }
  render() {
    return this.state.failed ? (
      <div className="bounds panel">
        <h2>页面暂时无法显示</h2>
        <p>已保存的数据不受影响。可以重新加载，或在服务中心查看诊断记录。</p>
        <button className="btn" onClick={() => this.setState({ failed: false })}>
          重新加载
        </button>
      </div>
    ) : (
      this.props.children
    )
  }
}
async function start() {
  if (!window.pywebview && location.hostname === '127.0.0.1')
    await new Promise<void>((resolve) => {
      window.addEventListener('pywebviewready', () => resolve(), { once: true })
      setTimeout(resolve, 2200)
    })
  const boot = (await rpc('boot')) || {
    mini: new URLSearchParams(location.search).has('mini'),
    keyError: '',
    data: Object.fromEntries(
      Object.keys(empty).map((k) => [
        k,
        JSON.parse(localStorage.getItem('orbit.' + k) || 'null') ?? empty[k as keyof Data],
      ]),
    ),
  }
  if (window.pywebview) {
    try {
      const field = await rpc('index', 'field.json')
      if (typeof field === 'string' && field.startsWith('{')) applyField(JSON.parse(field))
    } catch (error) {
      console.warn('无法读取更新的掉落资料', error)
    }
  }
  createRoot(document.getElementById('root')!).render(<Main boot={boot} />)
}
void start()

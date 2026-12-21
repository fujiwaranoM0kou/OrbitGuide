import { useState, useRef, useEffect, useLayoutEffect, useMemo, useDeferredValue } from 'react'
import { createRoot } from 'react-dom/client'
import {
  MousePointerClick,
  LockKeyhole,
  Search,
  X,
  Minus,
  Square,
  Compass,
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
  Keyboard,
  ArrowLeft,
  CloudCheck,
  CloudOff,
  Globe2,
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
  search,
  rpc,
  shopItems,
  publishedOrder,
  findGuide,
  warm,
} from './core'
import { AppCtx, Keys, Row, Title, Empty, LinkBtn, useApp } from './ui'
import { Home, MarketPage } from './Home'
import { Library, Editor, Reader } from './Library'
import { Workshop } from './Workshop'
import { AccountPage, Connection, LiveGuide, initial, matched, type Session } from './Account'
import articles from './data/articles.json'
import clips from './data/videos.json'
import { World } from './World'
import { ApiCenter } from './ApiCenter'
import './sources.css'
import atlasUrl from './data/atlas.json?url'
import 'animate.css'
import './style.css'

const standard = ([...articles, ...clips] as unknown as Item[])
  .map((t) => ({
    ...t,
    summary: [t.author, t.sourceName, t.published].filter(Boolean).join(' · '),
    aliases: [...(t.aliases || []), t.author || '', t.sourceName || ''],
    videos: t.video ? [{ url: t.video, title: t.title }] : [],
  }))
  .sort(publishedOrder)
const navItems = {
  home: Compass,
  guardian: UserRound,
  shop: Store,
  world: Globe2,
  build: Swords,
  guide: Map,
  atlas: LibraryBig,
  lab: FlaskConical,
  fav: Bookmark,
  recent: History,
  api: Braces,
  settings: Settings2,
}
const keyLabels = {
  toggle: '显示或隐藏小窗',
  search: '小窗快速搜索',
  lock: '锁定小窗并让鼠标穿透',
  prev: '攻略上一步',
  next: '攻略下一步',
}
function Settings() {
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
          Orbit 1.2 ·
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
type Boot = { data: Partial<Data>; mini: boolean; keyError: string }
function Main({ boot }: { boot: Boot }) {
  const [data, update] = useState({ ...empty, ...boot.data })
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
  const [detail, setDetail] = useState(''),
    [step, stepTo] = useState(0)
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
  const guides = useMemo(() => [...data.custom, ...standard], [data.custom])
  const shops = useMemo(() => safeShops(market.market), [market.market, version])
  const all = useMemo(() => [...guides, ...shopItems(shops), ...atlas], [guides, atlas, shops])
  const active = all.find((t) => t.id === detail)
  const term = useDeferredValue(q)
  const primary = useMemo(() => {
    const favs = (miniTab === '收藏' ? data.favs : miniTab === '最近' ? data.recent : [])
      .map((id) => all.find((t) => t.id === id))
      .filter((v) => !!v)
    const ids =
      mini && miniTab !== '推荐'
        ? favs
        : [
            ...data.recent.slice(0, 3).map((id) => all.find((t) => t.id === id)),
            ...['new-light', 'vault-of-glass', 'prophecy', 'deep-stone-crypt'].map((topic) =>
              findGuide(guides, topic, data.tiers),
            ),
            ...guides.filter((g) => g.kind === 'build').slice(0, 3),
          ].filter((v) => !!v)
    return [...new Set(ids)]
  }, [all, miniTab, data.favs, data.recent, data.tiers, guides])
  const hits = useMemo(
    () => (term.trim() ? search(all, term, data.favs, 60) : primary),
    [primary, all, term, data.favs],
  )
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
        const error = await rpc('save', { key, value })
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
    void fetch(atlasUrl)
      .then((r) => r.json())
      .then((items: Item[]) => {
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
  function dismiss() {
    find(mini)
    query('')
    select(0)
    bar.current?.blur()
  }
  function nav(s: string) {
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
    setDetail('')
    dismiss()
    if (mini) {
      pageTo('home')
      switchTo('最近')
    }
  }
  function open(t: Item, at?: number) {
    dismiss()
    if (t.kind === 'shop') {
      setShop(t.shopId || 'xur')
      nav('shop')
      if (t.id.startsWith('stock-')) focusStock(t.title)
      return
    }
    if (!active) scroll.current = main.current?.scrollTop || 0
    setDetail(t.id)
    stepTo(at ?? data.progress[t.id] ?? 0)
    void save('recent', [t.id, ...data.recent.filter((i) => i !== t.id)].slice(0, 45))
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
    requestAnimationFrame(() => bar.current?.focus())
  }
  function setStep(n: number) {
    if (!active?.sections?.length) return
    const next = Math.min(active.sections.length - 1, Math.max(0, n))
    stepTo(next)
    void save('progress', { ...data.progress, [active.id]: next })
  }
  useLayoutEffect(() => {
    main.current?.scrollTo(0, detail ? 0 : scroll.current)
  }, [detail, page])
  useLayoutEffect(() => {
    window.orbitEvent = (action: string, arg?: any) => {
      if (action === 'open') {
        const t = all.find((v) => v.id === arg)
        if (t) open(t)
        else showSearch()
      }
      if (action === 'search') showSearch()
      if (action === 'toggle' && mini && !active && page === 'home') {
        const match = findGuide(guides, matched(session), data.tiers)
        if (match) open(match)
        else showSearch()
      }
      if (action === 'account') {
        void account()
        void sync()
      }
      if (action === 'next' || action === 'prev') setStep(step + (action === 'next' ? 1 : -1))
      if (action === 'lock') lock(!!arg)
      if (action === 'markets') void sync()
      if (action === 'pause') window.dispatchEvent(new Event('orbitPause'))
      if (action === 'sync')
        void rpc('boot').then((b: Boot) => {
          keyErr(b.keyError)
          update((d) => ({ ...d, [arg]: b.data[arg as keyof Data] }))
        })
    }
    const keydown = (e: KeyboardEvent) => {
      if (editing) {
        if (e.key === 'Escape') editTo(undefined)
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
    const id = new URLSearchParams(location.search).get('id')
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
      {!q && <LiveGuide compact />}
      {mini && !q ? (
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
        <small>{q ? '匹配结果' : '快捷访问'} · 支持拼音、首字母和别名</small>
      )}
      {hits.map((t, i) => (
        <Row key={t.id} t={t} selected={i === choice} idx={i} />
      ))}
      {hits.length === 0 && <Empty>{q ? '没有找到匹配项，试试名称的前几个字。' : '暂无记录'}</Empty>}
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
                  星轨<small>ORBIT</small>
                </div>
              </div>
              <nav>
                {Object.entries(navItems).map(([k, G]) => (
                  <div key={k}>
                    {k === 'fav' && <div className="divider" />}
                    <button onClick={() => nav(k)} className={page === k ? 'active' : ''}>
                      <G size={19} />
                      {names[k]}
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
                      ? '商店已同步'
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
                {locked ? '鼠标穿透 · ' + data.keys.lock + ' 解锁' : '星轨 · 速查'}
                <div className="grow" />
                {!keyError && !!window.pywebview && (
                  <button title={'鼠标穿透 · ' + data.keys.lock} className="icon" onClick={() => rpc('lock')}>
                    {locked ? <LockKeyhole size={16} /> : <MousePointerClick size={16} />}
                  </button>
                )}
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
                  <button title="退出" className="close" onClick={() => rpc('close')}>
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
            <main ref={main}>
              <div className="bounds" hidden={!!active} key={page}>
                {mini && page === 'home' ? (
                  results
                ) : page === 'home' ? (
                  <>
                    <LiveGuide />
                    <Home />
                  </>
                ) : page === 'guardian' ? (
                  <AccountPage />
                ) : page === 'world' ? (
                  <World key={String(session.configured)} />
                ) : page === 'api' ? (
                  <ApiCenter
                    key={[session.selected, session.profile?.characterId, session.signed].join('-')}
                  />
                ) : page === 'settings' ? (
                  <Settings />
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
              {active && (
                <div className="bounds enter" key={active.id}>
                  <Reader t={active} />
                </div>
              )}
            </main>
            {mini && (
              <footer>
                <span>
                  {active?.sections?.length
                    ? '翻页 ' + data.keys.prev + ' / ' + data.keys.next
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
  createRoot(document.getElementById('root')!).render(<Main boot={boot} />)
}
void start()

import { pinyin } from 'pinyin-pro'

export type Link = { title: string; url: string }
export type Item = {
  assignments?: string[]
  managed?: boolean
  pointers?: Record<string, { url: string; quote: string; part: number }>
  route?: string
  jump?: number
  id: string
  title: string
  category: string
  summary: string
  tags: string[]
  icon?: string
  aliases?: string[]
  details?: { label: string; value: string }[]
  url?: string
  kind?: 'build' | 'guide' | 'shop'
  level?: string
  topic?: string
  published?: string
  sourceName?: string
  sourceTier?: string
  author?: string
  language?: string
  video?: string
  minutes?: number
  sections?: { title: string; body: string; image?: string; caption?: string }[]
  sources?: Link[]
  videos?: Link[]
  shopId?: string
}
export type Goods = {
  purchase?: string
  canPurchase?: boolean | null
  owned?: boolean
  ownedCount?: number
  perks?: string[]
  expiresAt?: string
  atlasId?: string
  name: string
  type?: string
  icon?: string
  cost?: string
  tier?: string
  description?: string
  nameEn?: string
  url?: string
  hash?: number
}
export type Shop = {
  official?: boolean
  id: string
  name: string
  source: string
  sourceName: string
  status: string
  note: string
  expiresAt: string
  asOf?: string
  items: Goods[]
}
export type Market = { updatedAt: string; shops: Shop[] }
export type MarketState = { cached?: boolean; market?: Market; busy: boolean; error: string }
export type Plan = {
  id: string
  name: string
  role: string
  element: string
  picks: Record<string, string>
  stats: number[][]
  base: number
  mods: number[][]
  note: string
}
export const defaults = {
  widgets: 'Alt+H',
  hudEdit: 'Ctrl+Alt+H',
  assistant: 'Alt+J',
  toggle: 'Alt+G',
  search: 'Alt+Q',
  lock: 'Alt+L',
  prev: 'Alt+PageUp',
  next: 'Alt+PageDown',
}
export type Data = {
  localVision?: boolean
  autoRoute: boolean
  localSearch: boolean
  vaultGoals?: import('./guardianTypes').VaultGoal[]
  vaultSets?: import('./guardianTypes').VaultSet[]
  agenda?: import('./agendaLogic').Settings
  vaultViews?: Record<string, string>
  vaultMarks: Record<string, string>
  keys: typeof defaults
  tiers: Record<string, string>
  favs: string[]
  recent: string[]
  done: string[]
  reduce: boolean
  custom: Item[]
  plans: Plan[]
  checks: string[]
  cues: Record<string, string>
  opacity: number
  progress: Record<string, number>
  scale: number
}
export const empty: Data = {
  autoRoute: true,
  localVision: false,
  localSearch: true,
  keys: defaults,
  vaultGoals: [],
  vaultSets: [],
  agenda: {},
  vaultViews: {},
  vaultMarks: {},
  tiers: {},
  favs: [],
  recent: [],
  done: [],
  reduce: false,
  custom: [],
  plans: [],
  checks: [],
  cues: {},
  opacity: 86,
  progress: {},
  scale: 1,
}
declare global {
  interface Window {
    pywebview?: { api: { rpc: (action: string, payload?: unknown) => Promise<any> } }
    orbitEvent?: (action: string, value?: any) => void
  }
}
export const rpc = (act: string, val?: unknown) =>
  window.pywebview?.api?.rpc(act, val) ?? Promise.resolve(null)
export function external(url: string) {
  if (!/^https:\/\/[^/]+/i.test(url)) return
  if (window.pywebview) void rpc('external', url)
  else window.open(url, '_blank', 'noopener,noreferrer')
}
export const norm = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ûùúü]/g, 'u')
    .replace(/[\s\p{P}\p{S}]/gu, '')
type SearchKey = {
  title: string
  aliases: string[]
  tags: string[]
  body: string
  py: string
  initials: string
}
const index = new WeakMap<Item, SearchKey>()
const aliasGroups = [
  ['突袭', '团队副本', 'raid', '团本'],
  ['地牢', 'dungeon'],
  ['商店', '商城', '商人', '刷新'],
  ['配装', 'bd', 'build', '配装攻略'],
  ['剧情', '主线', '战役', 'campaign'],
  ['新手', '萌新', '入坑'],
  ['术士', 'warlock', 'ss'],
  ['猎人', 'hunter', 'lr'],
  ['泰坦', 'titan', 'tt'],
  ['异域', '金装', '金色', 'exotic'],
  ['虚空', '紫', 'void'],
  ['烈日', '火', 'solar'],
  ['电弧', '电', 'arc'],
  ['缚丝', '丝', 'strand'],
  ['冰影', '冰', 'stasis'],
  ['装备', '护甲', '防具'],
  ['先锋', '先锋行动', 'pve'],
  ['熔炉竞技场', '熔炉', 'pvp'],
  ['技能', '分支', '能力'],
  ['词条', 'perk'],
  ['模组', 'mod'],
]
function entry(t: Item) {
  let cached = index.get(t)
  if (cached) return cached
  const tags = [t.category, ...t.tags, ...(t.kind === 'build' ? ['配装'] : t.kind === 'shop' ? ['商店'] : [])]
  const py = pinyin(t.title, { toneType: 'none', type: 'array', nonZh: 'consecutive' })
  cached = {
    title: norm(t.title),
    aliases: [
      ...(t.aliases || []),
      ...(t.kind === 'build'
        ? t.tags
            .filter((tag) => ['虚空', '电弧', '烈日', '冰影', '缚丝', '棱镜'].includes(tag))
            .flatMap((tag) => {
              const combo = tag + t.category
              const syllables = pinyin(combo, { toneType: 'none', type: 'array' })
              return [combo, syllables.join(''), syllables.map((s) => s[0]).join('')]
            })
        : []),
    ].map(norm),
    tags: tags.concat(aliasGroups.filter((g) => tags.includes(g[0])).flat()).map(norm),
    body: norm(t.summary + ' ' + (t.sections || []).map((s) => s.title + ' ' + s.body).join(' ')),
    py: norm(py.join('')),
    initials: norm(py.map((w) => w[0]).join('')),
  }
  index.set(t, cached)
  return cached
}
export function warm(items: Item[]) {
  let n = 0
  function batch() {
    const start = performance.now()
    while (n < items.length && performance.now() - start < 9) entry(items[n++])
    if (n < items.length) setTimeout(batch, 12)
  }
  setTimeout(batch, 60)
}
function oneOff(a: string, b: string) {
  if (a.length < 3 || Math.abs(a.length - b.length) > 1) return false
  let i = 0,
    j = 0,
    err = 0
  while (i < a.length && j < b.length) {
    if (a[i] !== b[j]) {
      if (++err > 1) return false
      if (a.length < b.length) {
        j++
        continue
      }
      if (a.length > b.length) {
        i++
        continue
      }
      if (a[i] === b[j + 1] && a[i + 1] === b[j]) {
        i++
        j++
      }
    }
    i++
    j++
  }
  return err + a.length - i + b.length - j <= 1
}
function weight(t: SearchKey, q: string) {
  if (t.title === q) return 140
  if (t.aliases.includes(q)) return 128
  if (t.title.startsWith(q)) return 115
  if (t.title.includes(q)) return 105
  if (t.aliases.some((a) => a.includes(q))) return 98
  if (t.initials === q || t.py === q) return 94
  if (t.tags.includes(q)) return 90
  if (q.length > 1 && (t.initials.startsWith(q) || t.py.startsWith(q))) return 82
  if (t.tags.some((a) => a.includes(q))) return 77
  if (q.length > 1 && (t.initials.includes(q) || t.py.includes(q))) return 71
  if (oneOff(q, t.title) || oneOff(q, t.py) || oneOff(q, t.initials) || t.aliases.some((a) => oneOff(q, a)))
    return 68
  if (q.length >= 2) {
    let i = -1
    for (const c of q) {
      i = t.title.indexOf(c, i + 1)
      if (i < 0) break
    }
    if (i >= 0) return 62
  }
  return t.body.includes(q) ? 30 : 0
}
export function search(items: Item[], q: string, favs: string[] = [], limit = 100) {
  const parts = q.trim().split(/\s+/).map(norm).filter(Boolean)
  if (!parts.length) return items.slice(0, limit)
  const favorites = new Set(favs)
  const hits: { s: number; t: Item }[] = []
  for (const t of items) {
    const e = entry(t)
    let s = 0
    for (const part of parts) {
      const m = weight(e, part)
      if (!m) {
        s = 0
        break
      }
      s += m
    }
    if (s > 0)
      hits.push({
        s:
          s +
          (t.id === 'shop-xur' &&
          ['ix', '玖', '九', 'xur', '仄', '老九', '九爷', '九商', '九使者', '黑商'].includes(parts[0])
            ? 75
            : 0) +
          (favorites.has(t.id) ? 6 : 0) +
          (t.kind ? 2 : 0),
        t,
      })
  }
  return hits
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((i) => i.t)
}
export const names: Record<string, string> = {
  assistant: '攻略助手',
  lens: '目标识别',
  services: '服务中心',
  home: '探索首页',
  journey: '成长路线',
  guardian: '我的守护者',
  vault: '保险库',
  world: '世界动态',
  api: '接口中心',
  shop: '商店轮换',
  build: '配装攻略',
  guide: '关卡攻略',
  routes: '副本导航',
  discovery: '攻略更新',
  atlas: '游戏图鉴',
  lab: '配装实验室',
  fav: '我的收藏',
  recent: '最近浏览',
  settings: '偏好设置',
}
export function art(t: Item) {
  if (t.kind === 'shop') return t.shopId || 'weekly'
  if (t.topic === 'vault-of-glass') return 'vault'
  if (t.category === '武器') {
    const subject: Record<string, string> = {
      地牢: 'grasp-of-avarice',
      锻造: 'crafting',
      目的地: 'story',
      竞技场: 'control',
      高塔: 'weekly',
      火力战队: 'find-fireteam',
      智谋: 'gambit',
      刀剑: 'root-nightmares',
      重弹药: 'champions',
      特殊弹药: 'whisper',
      主弹药: 'vanguard',
    }
    return t.tags.map((tag) => subject[tag]).find(Boolean) || 'armor-basics'
  }
  if (
    t.topic &&
    [
      'arc-hunter',
      'arc-titan',
      'armor-basics',
      'champions',
      'control',
      'crafting',
      'deep-stone-crypt',
      'find-fireteam',
      'gambit',
      'grasp-of-avarice',
      'lightfall-calus',
      'new-light',
      'prophecy',
      'root-nightmares',
      'shattered-throne',
      'sparrow-racing',
      'spire-watcher',
      'vanguard',
      'void-warlock',
      'whisper',
      'witch-ritual',
    ].includes(t.topic)
  )
    return t.topic
  return (
    (
      {
        猎人: 'hunter',
        术士: 'warlock',
        泰坦: 'titan',
        突袭: 'vault',
        地牢: 'prophecy',
        新手: 'new-light',
        异域任务: 'whisper',
        先锋: 'vanguard',
        武器: 'crafting',
        智谋: 'gambit',
        熔炉竞技场: 'control',
      } as Record<string, string>
    )[t.category] || 'story'
  )
}
export const tiers = ['S', 'A', 'B', 'C', 'D']
export const tierOrder = (t: Item, marks: Record<string, string>) =>
  marks[t.id] ? tiers.indexOf(marks[t.id]) : tiers.length
export const publishedOrder = (a: Item, b: Item) => (b.published || '').localeCompare(a.published || '')
export function findGuide(guides: Item[], topic: string | undefined, marks: Record<string, string>) {
  if (!topic) return
  return guides
    .filter((t) => t.kind === 'guide' && t.topic === topic)
    .sort((a, b) => tierOrder(a, marks) - tierOrder(b, marks) || publishedOrder(a, b))[0]
}
export const category = (t: Item) => (t.kind === 'build' ? t.category + '配装' : t.category)
export const diff = (end: string) => Math.max(0, Date.parse(end) - Date.now())
export function remaining(time: string) {
  const s = Math.floor(diff(time) / 1000)
  if (!s) return '正在换期'
  return (
    (s >= 86400 ? Math.floor(s / 86400) + ' 天 ' : '') +
    [Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60]
      .map((n) => String(n).padStart(2, '0'))
      .join(':')
  )
}
export const safeShops = (market?: Market) =>
  market?.shops.map((s) =>
    diff(s.expiresAt) > 0
      ? s.official
        ? { ...s, items: s.items.filter((item) => !item.expiresAt || diff(item.expiresAt) > 0) }
        : s
      : { ...s, items: [], status: 'stale', note: '本轮清单已经到期，等待来源更新。' },
  ) || []
export function shopItems(shops: Shop[]): Item[] {
  return shops.flatMap((s) => [
    {
      id: 'shop-' + s.id,
      kind: 'shop' as const,
      shopId: s.id,
      title: s.name,
      category: '商店',
      summary: s.note,
      tags:
        s.id === 'xur'
          ? ['仄', '九', '九使者', '玖', '老九', '九爷', 'Xur', 'IX', '九商', '黑商', '周末商人']
          : s.id === 'eververse'
            ? ['光尘', '银币', 'Eververse']
            : ['艾达', '萨瓦拉'],
    },
    ...s.items.map((i, n) => ({
      id: 'stock-' + s.id + n,
      kind: 'shop' as const,
      shopId: s.id,
      title: i.name,
      category: s.name,
      summary: [i.type, i.cost].filter(Boolean).join(' · '),
      tags: [s.name, i.tier || ''],
      aliases: [i.nameEn || '', ...(i.perks || [])],
      icon: i.icon,
    })),
  ])
}
export function videoEmbed(url: string) {
  try {
    const u = new URL(url)
    if (u.protocol !== 'https:') return ''
    if (/(^|\.)bilibili\.com$/.test(u.hostname)) {
      const bv = u.pathname.match(/BV\w+/)?.[0]
      if (bv)
        return (
          'https://player.bilibili.com/player.html?bvid=' +
          bv +
          '&page=' +
          (Number(u.searchParams.get('p')) || 1) +
          (/^\d{1,6}$/.test(u.searchParams.get('t') || '') ? '&t=' + u.searchParams.get('t') : '') +
          '&autoplay=0&danmaku=0'
        )
    }
    const yt =
      u.hostname === 'youtu.be'
        ? u.pathname.slice(1)
        : /(^|\.)youtube\.com$/.test(u.hostname)
          ? u.searchParams.get('v')
          : ''
    if (yt && /^[a-zA-Z0-9_-]{11}$/.test(yt)) {
      const start = u.searchParams.get('t')?.match(/^(\d{1,6})s?$/)?.[1]
      return 'https://www.youtube-nocookie.com/embed/' + yt + (start ? '?start=' + start : '')
    }
  } catch {}
  return ''
}

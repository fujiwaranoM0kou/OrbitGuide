import { norm, shopItems, type Data, type Item, type Shop } from './core'
import { book, card, paths, position, stepId, label } from './routeIndex'
import { encounterItem, encounterName, origins, editions, craft, catalysts } from './fieldIndex'
import { activityLocation } from './semantic'
import { goalMatches } from './vaultProjectsLogic'
import type { Session } from './Account'

export type Settings = {
  access?: Record<string, boolean>
  ownedOnly?: boolean
  done?: string[]
  day?: string
  focus?: '剧情' | '装备' | '副本'
  pin?: string
  order?: string
}
export type Entry = {
  id: string
  area: '剧情' | '任务' | '装备' | '商店' | '副本' | '学习'
  title: string
  reason: string
  item?: Item
  page?: string
  priority: number
  until?: number
  target?: number
}
export type Context = { data: Data; guides: Item[]; atlas: Item[]; shops: Shop[]; state: Session }
export const expansions: Record<string, [number, string]> = {
  shadowkeep: [32, '暗影要塞'],
  'beyond-light': [64, '凌光之刻'],
  'witch-ritual': [256, '邪姬魅影'],
  'lightfall-calus': [512, '光陨之秋'],
  'final-shape': [1024, '终焉之形'],
  'edge-of-fate': [2048, '宿命边缘'],
  renegades: [4096, '反叛'],
  'last-wish': [8, '遗落之族'],
  'shattered-throne': [8, '遗落之族'],
  'garden-of-salvation': [32, '暗影要塞'],
  'pit-of-heresy': [32, '暗影要塞'],
  'deep-stone-crypt': [64, '凌光之刻'],
  'grasp-of-avarice': [128, '30 周年'],
  'vow-of-disciple': [256, '邪姬魅影'],
  'root-nightmares': [512, '光陨之秋'],
  'salvations-edge': [1024, '终焉之形'],
  'desert-perpetual': [2048, '宿命边缘'],
}
const base = new Set(['new-light', 'prophecy', 'vault-of-glass', 'kings-fall', 'crotas-end'])
export const selectable = paths.filter(
  (p) => !p.old && ['地牢', '突袭', '主线', '异域任务'].includes(p.category),
)
export function allowed(key: string, settings: Settings, versions?: number) {
  const p = book[key]
  if (!p || p.old) return false
  if (typeof settings.access?.[key] === 'boolean') return settings.access[key]
  if (!settings.ownedOnly || base.has(key)) return true
  const exp = expansions[key]
  return !!exp && versions != null && !!(versions & exp[0])
}
export const dayKey = (now: number) =>
  new Date(now - new Date(now).getTimezoneOffset() * 60000).toISOString().slice(0, 10)
const when = (n: number) =>
  new Date(n).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
function route(key: string, index?: number): Item {
  return index === undefined ? card[key] : { ...card[key], jump: index }
}
export function dropRoute(hash: number, cfg: Settings, versions?: number) {
  const options = origins.get(hash)?.filter((place) => allowed(place.key, cfg, versions)) || []
  const result = options.find((o) => o.title !== '活动掉落') || options[0]
  if (!result) return
  const path = book[result.key]
  return {
    item: encounterItem(result.key, result.title),
    title: path.name + ' · ' + encounterName(result.key, result.title),
    need: result.need,
  }
}
function knownPlaces(item: Item) {
  return [...new Set([Number(item.id.slice(2)), ...Array.from(editions.get(item.id) || [])])]
}
export function planDay({ data, state, shops, atlas, guides }: Context, now = Date.now()) {
  const settings = data.agenda || {}
  const profile = state.profile
  const versions = profile?.versionsOwned
  const role = profile?.characters.find((c) => c.id === profile.characterId)?.role
  const actions: Entry[] = []
  const seen = new Set<string>()
  function add(e: Entry) {
    if (!seen.has(e.id)) {
      actions.push(e)
      seen.add(e.id)
    }
  }
  const has = new Set(profile?.items.flatMap((i) => [i.atlasId, 'a-' + i.hash]))
  const active = activityLocation(state)
  if (active) {
    const p = active.path,
      n = active.jump ?? position(p, data)
    add({
      id: 'live-' + p.key,
      area: '副本',
      title: '继续 · ' + p.name,
      reason: (active.jump == null ? '本机阅读位置' : '活动任务匹配') + ' · ' + label(p.steps[n]),
      item: route(p.key, n),
      priority: 140,
    })
  }
  const stories = selectable.filter((p) => p.category === '主线' && allowed(p.key, settings, versions))
  const preferred = stories.find((p) => p.key === settings.order)
  const recent = data.recent.map((id) => stories.find((p) => 'path-' + p.key === id)).find(Boolean)
  for (const p of [preferred, recent, ...stories]) {
    if (!p) continue
    let n = p.steps.findIndex((s, i) => i >= position(p, data) && !data.checks.includes(stepId(p, s)))
    if (n === -1) n = p.steps.findIndex((s) => !data.checks.includes(stepId(p, s)))
    if (n === -1) continue
    const s = p.steps[n]
    add({
      id: 'story-' + stepId(p, s),
      area: '剧情',
      title: p.name + ' · ' + (s.mission && s.mission !== p.name ? s.mission : label(s)),
      reason: s.text,
      item: route(p.key, n),
      priority: 82,
    })
    break
  }
  for (const it of profile?.items || []) {
    if (it.quest && it.tracked && (!it.characterId || it.characterId === profile?.characterId)) {
      const p = selectable.find((p) => p.name === it.name && allowed(p.key, settings, versions))
      add({
        id: 'quest-' + it.hash,
        area: '任务',
        title: it.name,
        reason: '此角色正在追踪 · ' + (p ? '有对应攻略' : '查看任务物品'),
        item: p ? route(p.key) : undefined,
        page: 'guardian',
        priority: 92,
      })
    }
  }
  for (const goal of profile?.milestones || []) {
    const end = Date.parse(goal.endsAt || '')
    if (!(end > now && end - now <= 7 * 86400000)) continue
    const p = selectable.find((p) => p.name === goal.name && allowed(p.key, settings, versions))
    add({
      id: 'mile-' + goal.hash,
      area: '任务',
      title: goal.name,
      reason: when(end) + ' 轮换 · 请核对奖励领取状态',
      until: end,
      item: p ? route(p.key) : undefined,
      page: 'guardian',
      priority: end - now < 86400000 ? 101 : 60,
    })
  }
  const targetIds = new Set<number>()
  for (const g of data.vaultGoals || []) {
    if (profile?.items.some((i) => goalMatches(g, i))) continue
    targetIds.add(g.hash)
    const place = dropRoute(g.hash, settings, versions)
    if (!place && settings.ownedOnly && origins.has(g.hash)) continue
    add({
      id: 'wish-' + g.id,
      area: '装备',
      title: g.name,
      reason:
        (place ? place.title + ' · ' : '') + (g.perks.map((p) => p.name).join(' + ') || '已追踪武器版本'),
      item: place?.item,
      page: 'vault',
      priority: 88,
      target: g.hash,
    })
  }
  const byId = new Map(atlas.map((v) => [v.id, v]))
  function gear(id: string, reason: string, priority: number) {
    const item = byId.get(id)
    if (!item || !['武器', '装备'].includes(item.category) || has.has(id)) return
    const options = knownPlaces(item)
    const place = options.map((h) => dropRoute(h, settings, versions)).find(Boolean)
    if (!place && settings.ownedOnly) return
    if (!profile && !place) return
    add({
      id: 'gear-' + id,
      area: '装备',
      title: item.title,
      reason: reason + (place ? ' · ' + place.title : ' · 当前清单未匹配'),
      item: place?.item || item,
      priority,
    })
  }
  if (profile)
    for (const d of data.plans.filter((p) => p.role === role)) {
      for (const id of Object.values(d.picks)) gear(id, '方案「' + d.name + '」', 81)
    }
  for (const id of data.favs) gear(id, '已收藏', 70)
  for (const shop of shops) {
    const end = Date.parse(shop.expiresAt)
    if (!(end > now)) continue
    const links = shopItems([shop])
    for (const [i, g] of shop.items.entries()) {
      const until = Math.min(end, Date.parse(g.expiresAt || shop.expiresAt))
      if (!(until > now) || (!targetIds.has(g.hash || -1) && !data.favs.includes(g.atlasId || ''))) continue
      add({
        id: 'shop-' + shop.id + '-' + (g.hash || i),
        area: '商店',
        title: g.name,
        reason: shop.name + ' · ' + when(until) + ' 刷新 · 核对词条和购买条件',
        item: links[i + 1],
        until,
        priority: 103,
      })
    }
  }
  if (profile) {
    const important = profile.items.filter((i) => i.roll?.status === 'god' || i.roll?.status === 'keep')
    if (important.length)
      add({
        id: 'keeps',
        area: '装备',
        title: '查看推荐组合',
        reason: important.length + ' 件装备命中作者推荐 · 在保险库核对用途',
        priority: 61,
        page: 'vault',
      })
    for (const item of profile.items.filter((i) => i.equipped && i.characterId === profile.characterId)) {
      const cat = catalysts[item.hash]
      const prog = cat && profile.fieldProgress?.[cat.record]
      if (prog?.complete !== false || !prog.goals.length) continue
      const match = prog.goals.find((g) => cat.objectives.includes(g.hash) && g.value < g.total)
      const linked = byId.get(item.atlasId || 'a-' + item.hash)
      if (match && linked)
        add({
          id: 'catalyst-' + item.hash,
          area: '装备',
          title: cat.title,
          reason: '已装备 · 催化目标 ' + match.value + ' / ' + match.total,
          item: linked,
          priority: 65,
        })
    }
  }
  const guide = guides.find(
    (g) =>
      !data.done.includes(g.id) &&
      g.language !== '英文' &&
      !!g.sourceName &&
      (role ? g.kind === 'build' && (g.category === role || g.tags.includes(role)) : g.category === '新手'),
  )
  if (guide)
    add({
      id: 'lesson-' + guide.id,
      area: '学习',
      title: guide.title,
      reason: (role ? role + ' · ' : '') + guide.sourceName + ' · 未读原作',
      item: guide,
      priority: 48,
    })
  const score = (x: Entry) =>
    x.priority + (x.area === settings.focus ? 28 : 0) + (settings.pin === x.id ? 200 : 0)
  const done = settings.day === dayKey(now) ? settings.done || [] : []
  return actions
    .sort(
      (a, b) =>
        Number(done.includes(a.id)) - Number(done.includes(b.id)) ||
        score(b) - score(a) ||
        (a.until || Infinity) - (b.until || Infinity),
    )
    .map((a) => ({ ...a, done: done.includes(a.id) }))
}
export function personalLookup(
  raw: string,
  ctx: Context,
  now = Date.now(),
): { title: string; rows: Entry[]; note?: string } | undefined {
  const query = norm(raw)
  if (query.length < 2) return
  const p = ctx.state.profile,
    cfg = ctx.data.agenda || {}
  const timed = /快过期|将过期|快到期|要过期|即将刷新|限时/.test(query)
  const plan =
    /今天.*(干|做|刷|玩|任务|打|计划)|这周.*(做|刷|打|优先)|本周.*(做|刷|打|优先)|下一步做什么|我的日程|现在该/.test(
      query,
    )
  const goal = /我的目标|配装还差|我还缺|目标武器|我的配装缺/.test(query)
  const weapon =
    /我有哪些|我有没|我的仓库|我的保险库|我仓库|我有几|我有多少|我的武器|值得留|我的godroll|我该留/.test(
      query,
    )
  const progress = /我的.*(制作|红框|催化|模式进度)/.test(query)
  const source = /哪(里|儿)?(刷|掉|出|拿)|怎么(获取|获得)|掉落地点|从哪(里)?刷/.test(query)
  if (!timed && !plan && !goal && !weapon && !progress && !source) return
  if (goal && /配装/.test(query)) {
    if (!p) return { title: '配装缺件', rows: [], note: '连接自己的账号后核对库存。' }
    const role = p.characters.find((c) => c.id === p.characterId)?.role
    const plans = ctx.data.plans.filter((d) => d.role === role)
    const ids = new Set(p.items.flatMap((i) => [i.atlasId, 'a-' + i.hash]))
    const rows: Entry[] = []
    for (const d of plans) {
      for (const id of new Set(Object.values(d.picks))) {
        if (!id || ids.has(id)) continue
        const item = ctx.atlas.find((i) => i.id === id && ['武器', '装备'].includes(i.category))
        if (!item) continue
        const drop = knownPlaces(item)
          .map((h) => dropRoute(h, cfg, p.versionsOwned))
          .find(Boolean)
        rows.push({
          id: d.id + id,
          title: item.title,
          area: '装备',
          item: drop?.item || item,
          reason: '方案「' + d.name + '」 · ' + (drop?.title || '查看图鉴来源'),
          priority: 0,
        })
      }
    }
    return {
      title: '配装缺件 · ' + rows.length + ' 项',
      rows,
      note: !plans.length
        ? '当前职业还没有保存的配装。'
        : p.inventoryWarning || '按图鉴编号核对已选武器和护甲，未包含具体随机词条。',
    }
  }
  if (timed || plan || goal) {
    const rows = planDay(ctx, now).filter(
      (a) => !a.done && (!timed || a.until) && (!goal || a.area === '装备' || a.area === '商店'),
    )
    return {
      title: timed ? '近期轮换' : goal ? '个人装备目标' : '今日优先项',
      rows,
      note: !p ? '连接账号后可加入角色目标与库存。' : !rows.length ? '当前资料没有匹配的待办。' : undefined,
    }
  }
  const equip = ctx.atlas.filter((a) => ['武器', '装备'].includes(a.category))
  const named = equip
    .filter((a) => [a.title, ...(a.aliases || [])].some((n) => norm(n).length > 1 && query.includes(norm(n))))
    .sort((a, b) => b.title.length - a.title.length)
  if (source && !weapon && !progress) {
    const item = named[0]
    if (!item) return
    const entries = knownPlaces(item).flatMap((hash) => {
      const x = dropRoute(hash, cfg, p?.versionsOwned)
      return x
        ? [
            {
              id: String(hash),
              title: item.title,
              reason: x.title + (x.need ? ' · ' + x.need : ''),
              item: x.item,
              priority: 0,
              area: '副本' as const,
            },
          ]
        : []
    })
    const hint = item.details?.find((d) => d.label === '收藏来源')?.value
    return {
      title: '获取途径 · ' + item.title,
      rows: entries.length
        ? entries
        : [
            {
              id: item.id,
              title: item.title,
              item,
              area: '装备',
              priority: 0,
              reason: hint || '图鉴没有精确掉落记录，查看关联原作',
            },
          ],
      note: '含历史版本，具体轮换以游戏为准。',
    }
  }
  if (!p) return { title: '个人查询', rows: [], note: '请先在「我的守护者」连接自己的 Bungie 账号。' }
  const rows: Entry[] = []
  if (progress) {
    const refs: Record<number, { record?: number | null }> = /催化/.test(query) ? catalysts : craft
    for (const [id, r] of Object.entries(refs)) {
      const item = equip.find((a) => a.id === 'a-' + id)
      const x = r.record ? p.fieldProgress?.[r.record] : undefined
      if (!item || !x || (named.length && !named.includes(item))) continue
      rows.push({
        id,
        title: item.title,
        item,
        area: '装备',
        priority: 0,
        reason:
          (x.complete ? '已完成' : x.complete === false ? '进行中' : '可见目标') +
          ' · ' +
          x.goals.map((g) => g.value + '/' + g.total).join(' · '),
      })
    }
    return {
      title: '个人进度',
      rows,
      note: rows.length ? '仅展示账号可见的成就记录。' : '未读取到对应进度。',
    }
  }
  const recommended = /值得留|godroll|我该留/.test(query)
  const types = [
    ...new Set(p.items.map((i) => i.type).filter((t): t is string => !!t && query.includes(norm(t)))),
  ]
  const inventory = p.items.filter((i) => {
    if (!['武器', '装备'].includes(i.category)) return false
    if (/武器|几把/.test(query) && !/护甲|防具/.test(query) && i.category !== '武器') return false
    if (/护甲|防具/.test(query) && !query.includes('武器') && i.category !== '装备') return false
    if (/仓库|保险库/.test(query) && i.location !== '仓库') return false
    if (named.length && !named.some((a) => i.name === a.title || i.atlasId === a.id)) return false
    if (types.length && !types.includes(i.type || '')) return false
    const tier = query.match(/t([0-5])/)
    if (tier && i.gearTier !== Number(tier[1])) return false
    if (/异域/.test(query) && !i.tier.includes('异域')) return false
    return (
      !recommended || i.roll?.status === 'god' || (!query.includes('godroll') && i.roll?.status === 'keep')
    )
  })
  const unknown = query.replace(
    /我的保险库|我的仓库|我的武器|我仓库|我有没[有]?|我有几|我有多少|我有哪些|我的|我该留|有哪些|哪些|多少|几把|几件|值得留|异域|武器|护甲|防具|装备|godroll|t[0-5]|把|件|有|吗|里|的|在|和/g,
    '',
  )
  if (unknown && !named.length && !types.length && !recommended)
    return { title: '库存查询', rows: [], note: '没有识别到具体装备名称，试试图鉴里的完整名称。' }
  for (const i of inventory) {
    const item = equip.find((a) => a.id === i.atlasId || a.id === 'a-' + i.hash)
    rows.push({
      id: i.instanceId,
      title: i.name,
      reason: [
        i.location,
        i.gearTier != null ? 'T' + i.gearTier : '',
        i.roll?.status === 'god' ? 'God Roll' : i.roll?.status === 'keep' ? '作者推荐' : '',
        ...i.perks.slice(0, 2),
      ]
        .filter(Boolean)
        .join(' · '),
      area: '装备',
      priority: 0,
      item,
      page: 'vault',
      target: i.hash,
    })
  }
  return {
    title: '按当前库存匹配到 ' + rows.length + ' 件',
    rows,
    note: p.inventoryWarning || (!rows.length ? '未匹配到物品，检查最新同步时间。' : undefined),
  }
}

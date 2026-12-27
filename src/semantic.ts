import type { Session } from './Account'
import { type Item, type Data, norm, publishedOrder, tierOrder, search } from './core'
import {
  paths,
  book,
  card,
  chapters,
  currentPath,
  position,
  references,
  label,
  stepId,
  type Path,
} from './routeIndex'

// Aliases express search intent. They are never used as quotations or gameplay instructions.
const concepts: Record<string, string> = {
  猎人: 'hunter|lr|猎手',
  术士: 'warlock|ss',
  泰坦: 'titan|tt',
  棱镜: 'prismatic|稜鏡',
  缚丝: 'strand|缚丝|缚絲',
  电弧: 'arc',
  虚空: 'void',
  冰影: 'stasis',
  烈日: 'solar',
  配装: 'build|builds|bd|配裝|搭配|怎么配|抄作业|配一套|配什么|流派|配法',
  新手: '新光|萌新|入门|入坑|刚玩|新玩家|零基础|刚开始|新萌|new player|new light|beginner',
  回归: '回坑|回游|returning player',
  突袭: '团本|团队副本|六人本|raid|raids',
  地牢: '三人本|dungeon|dungeons',
  剧情: '主线|战役|campaign|story',
  异域任务: '金枪本|异域副本|exotic mission',
  解谜: '解密|解秘|谜题|机关|puzzle',
  隐藏宝箱: '隐藏箱|隐藏宝箱|暗箱|宝箱位置|隐藏箱子|secret chests|secret chest|hidden chest',
  红框: '红边|红边箱|红箱|红框箱|red border|deepsight chest',
  尾王: '尾关|尾boss|最终首领|最后一关|关底|最终boss|final boss|last boss',
  机制: '打法|怎么打|如何打|打不过|mechanics|mechanic',
  流程: '通关|路线|地毯式|带路|开荒|walkthrough',
  收集: '收集品|收藏品|全收集|collectibles|collectible',
  挑战: 'challenge',
  催化: '催化剂|催化器|catalyst',
  获取: '获得|怎么拿|哪里拿|在哪拿|怎么得|怎么刷|解锁|入手|哪里出|how to get|unlock',
  掉落: '掉落表|掉落池|奖励|刷取|loot|loot table|farm',
  聚焦: '定向|focus|focusing|attunement',
  武器: '枪械|武器推荐|枪支|刷什么枪|什么枪|weapon|weapons',
  武器取舍:
    '该不该留|该留不该留|留哪些|值得留|留什么|值不值得留|要不要留|该不该拆|能拆吗|能不能拆|该拆|值得保留|好不好用',
  异域: '金装|金枪|exotic',
  词条: '特性|perk|perks|roll|god roll',
  锻造: '塑形|蓝图|打造|craft|crafting',
  光等: '提光|提升光等|战力|power level',
  护甲: '防具|armor|armour',
  属性: '六维|stats',
  勇士: 'champion|champions',
  日落: 'nightfall',
  宗师: '宗师日落|grandmaster|gm|gmnf',
  智谋: 'gambit',
  试炼: '奥斯里斯|奥西里斯试炼|trials|trials of osiris',
  PvP: '熔炉|竞技场|crucible|打人',
  PvE: '打怪|刷怪',
  单人: '单刷|独狼|单通|solo',
  无瑕: '无暇|flawless',
  输出: 'dps|伤害|打桩',
  清怪: '清场|割草|清杂|add clear|ad clear',
  生存: '保命|续航|回血|不死|不容易死|容易死|老是死|总是死|老死|暴毙|扛不住|站得住|站不住|恢复|治疗|治愈|减伤|抗性|无敌|healing|survival|survivability|immortal',
  简单: '无脑|低门槛|低要求|轮椅|手残|懒人|0手法|零手法|有手就行|easy',
  近战: '拳头|肘击|一拳|melee',
  黑话: '简称|术语|黑话大全|slang',
  加拉尔号角: '狼头|狼筒|狼炮|加拉尔|gjallarhorn|gjally',
  破冰者: '冰狙|ice breaker',
  领航员: 'navigator',
  全面爆发: 'outbreak perfected|outbreak',
  神性: '神圣裁决|圣光制裁|divinity',
  冥冥低语: '虫狙|蠕虫低语|whisper of the worm',
  碎愿者: 'wish ender',
  埃希恩: '阿泰恩|埃希昂|atheon',
  胡克: 'rhulk',
  欧里克斯: 'oryx',
  奈扎雷克: 'nezarec',
  真理: 'verity',
  见证者: 'the witness|witness',
  神谕: 'oracle|oracles',
  合成感受器: '合成手|synthoceps',
  T5: '五阶|tier 5',
}
const shortcuts: Record<string, string> = {
  棱镜: '棱镜',
  棱: '棱镜',
  虚空: '虚空',
  虚: '虚空',
  紫: '虚空',
  火: '烈日',
  烈日: '烈日',
  电: '电弧',
  电弧: '电弧',
  冰: '冰影',
  冰影: '冰影',
  绿: '缚丝',
  丝: '缚丝',
  缚丝: '缚丝',
}
const roles: Record<string, string> = { 猎: '猎人', 泰: '泰坦', 术: '术士' }
function expandClass(s: string) {
  return s.replace(
    /(棱镜?|虚空?|紫|烈日|火|电弧?|冰影?|缚丝|丝|绿)(猎|泰|术)(人|士|坦)?/g,
    (_, sub, role) => shortcuts[sub] + roles[role],
  )
}
const fold = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[-_.\s]+/g, ' ')
function pattern(words: string[]) {
  const variants = words
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((word) => {
      const part = fold(word)
        .replace(/[.*+?^\${}()|[\]\\]/g, '\\$&')
        .replaceAll(' ', '\\s*')
      return (/[a-z]/.test(part[0]) ? '(?<![a-z])' : '') + part + (/[a-z]$/.test(part) ? '(?![a-z])' : '')
    })
  return new RegExp(variants.join('|'))
}
const vocabulary = Object.entries(concepts).map(([key, aliases]) => ({
  key,
  re: pattern([key, ...aliases.split('|')]),
}))
const wordsOf = (s: string) => vocabulary.filter(({ re }) => re.test(s)).map(({ key }) => key)
const optional = new Set([
  '获取',
  '机制',
  '流程',
  '配装',
  '简单',
  '新手',
  '回归',
  '输出',
  '单人',
  'PvE',
  '收集',
  '掉落',
])
const roleNames = new Set(Object.values(roles))
const elements = new Set(Object.values(shortcuts))

const alternateNames: Record<string, string[]> = {
  'vault-of-glass': ['玻璃穹顶', '玻璃库', '玻璃本', '阿泰恩', '埃希恩', 'Atheon'],
  'vow-of-disciple': ['VOD', 'Rhulk'],
  'root-nightmares': ['奈扎雷克', 'Nezarec'],
  'kings-fall': ['王之陨落', '欧里克斯', 'Oryx'],
  'deep-stone-crypt': ['深石墓室', '深石地库'],
  'salvations-edge': ['救赎边', '救赎之缘'],
  'garden-of-salvation': ['救赎庭园'],
  'vespers-host': ['晚星地牢'],
  'warlords-ruin': ['战争领主废墟'],
  'spire-watcher': ['牛仔地牢'],
  'witch-ritual': ['女巫女王', '邪姬'],
  'final-shape': ['终焉之型', 'TFS'],
  'grasp-of-avarice': ['贪婪之手'],
  'crotas-end': ['克洛塔的终结'],
  'desert-perpetual': ['DP'],
  divinity: ['神性', 'Divinity', '神圣裁决'],
  verity: ['真理', 'Verity'],
  network: ['异常网络'],
  outbreak: ['全面爆发固有'],
  prison: ['监牢'],
  pearls: ['玻璃珍珠'],
  touch: ['恶意触碰'],
  navigator: ['领航员催化'],
  whisper: ['虫狙', '蠕虫低语'],
  avalon: ['阿瓦隆', 'Avalon'],
}
// Broad tags (e.g. an element or destination) must not lock the entire result set to one campaign.
const broad = new Set([
  '新手',
  '月球',
  '缚丝',
  '冰影',
  '见证者',
  '卡鲁斯',
  '边界',
  '奇异子',
  '史诗',
  '破冰者',
  '王座',
  '解密',
  '机关',
  '谜题',
])
const routeNames = paths.map((p) => ({
  path: p,
  re: pattern([
    p.name,
    p.english?.replace(/^the /i, '') || '',
    ...p.labels.filter((k) => !broad.has(k)),
    ...(alternateNames[p.key] || []),
  ]),
}))
function namedRoute(q: string) {
  let match: Path | undefined,
    longest = 0
  for (const { path, re } of routeNames) {
    const part = q.match(re)?.[0]
    if (part && part.length > longest) {
      longest = part.length
      match = path
    }
  }
  return match?.key === 'verity' && /老[4四]/.test(q) ? book['salvations-edge'] : match
}

export function activityExpiry(s: Session) {
  const sync = Date.parse(s.activityUpdated || '')
  const source = s.activity?.mintedAt ? Date.parse(s.activity.mintedAt) : sync
  if (!Number.isFinite(sync) || !Number.isFinite(source) || source > sync + 30_000) return 0
  return Math.min(Math.min(sync, source) + 160_000, (s.expires ?? Infinity) * 1000)
}
export function currentActivity(s?: Session) {
  if (!s?.signed || s.cached || !s.follow || s.activityError || !s.activityUpdated || !s.activity?.hash)
    return
  if (Date.parse(s.activityUpdated) <= Date.now() && Date.now() < activityExpiry(s)) return s.activity
}

function activityPath(s?: Session) {
  const a = currentActivity(s)
  const p = a && currentPath(a.hash, a.guideId)?.route
  if (p && !book[p]?.old) return book[p]
}

function stageItem(p: Path, jump: number): Item {
  const s = p.steps[jump]
  return {
    ...card[p.key],
    jump,
    title: p.name + ' · ' + label(s) + '　' + (s.mission || s.text.split(/[。\n]/)[0].slice(0, 30)),
    summary: s.objective || s.text,
  }
}

/** Only objectives carried by this activity's actor and backed by the same live response.
 * A raid record is historical, never evidence of a live encounter. */
export function routeEvidence(path: Path, activity: NonNullable<Session['activity']>) {
  if (
    path.old ||
    (path.category !== '主线' && path.category !== '支线') ||
    !activity.characterId ||
    !activity.startedAt ||
    !activity.mintedAt
  )
    return []
  const minted = Date.parse(activity.mintedAt),
    started = Date.parse(activity.startedAt)
  if (!Number.isFinite(minted) || !Number.isFinite(started) || started > minted + 30000) return []
  const signals =
    activity.questEvidence?.filter(
      (entry) =>
        (entry.source === 'ItemObjectives' || entry.source === 'CharacterProgressions') &&
        Number.isSafeInteger(entry.itemHash) &&
        entry.itemHash > 0 &&
        Array.isArray(entry.objectives) &&
        entry.objectives.some(
          (o) =>
            o.objectiveHash > 0 &&
            (o.completionValue == null || o.progress == null || o.progress < o.completionValue),
        ),
    ) || []
  return path.steps.flatMap((s, i) => {
    const signal = signals.find((q) => s.id === 'q' + q.itemHash)
    return signal ? [{ i, signal }] : []
  })
}
export function activityLocation(session?: Session) {
  const activity = currentActivity(session)
  if (!activity) return
  const routes = paths.filter((p) => !p.old && p.hashes.includes(activity.hash))
  if (routes.length !== 1) return
  const path = routes[0]
  let jump: number | undefined
  const evidence = routeEvidence(path, activity)
  let missionMatches: number[] = []
  let conflict = evidence.length > 1
  let origin = '活动匹配'
  if (path.category === '主线' || path.category === '支线') {
    const mission = activity.name
      ?.trim()
      .replace(/^任务[：:]\s*/, '')
      .replace(/\s*[:：]\s*(普通|传说|高级|专家|大师|宗师|标准|勇者|史诗|传奇|神话|终极|等级\s*\d+)$/, '')
      .trim()
    const steps = mission ? path.steps.flatMap((s, i) => (s.mission === mission ? [i] : [])) : []
    missionMatches = steps
    const target = evidence[0]?.i
    if (target != null && steps.length && !steps.includes(target)) conflict = true
    if (!conflict && target != null) {
      jump = target
      origin = '任务目标匹配'
    } else if (!conflict && steps.length === 1) {
      jump = steps[0]
      origin = '任务名匹配'
    } else if (conflict) origin = '任务待确认'
  }
  const item = jump == null ? card[path.key] : stageItem(path, jump)
  return {
    path,
    item,
    jump,
    origin,
    conflict,
    evidence,
    missionMatches,
    sessionKey: [path.key, activity.hash, activity.characterId, activity.startedAt].join('/'),
    key: [
      path.key,
      activity.hash,
      activity.characterId,
      activity.startedAt,
      conflict ? 'conflict' : (jump ?? 'route'),
    ].join('/'),
  }
}

function preferences(g: Item, data: Data) {
  return (data.favs.includes(g.id) ? 1.5 : 0) + (5 - tierOrder(g, data.tiers)) * 0.4
}
function pinned(g: Item, p: Path, i: number) {
  const step = p.steps[i]
  return step && (step.clip?.[0] === g.id || !!g.pointers?.[stepId(p, step)])
}

/** Always use an exact activity id or Bungie-derived topic. Progress is local reading state. */
export function recommendGuides(guides: Item[], session: Session, data: Data, limit = 4): Item[] {
  const a = currentActivity(session)
  if (!a || limit < 1) return []
  const p = activityPath(session)
  const mission = activityLocation(session)
  const start = mission?.jump ?? (p && p.steps.length ? position(p, data) : 0)
  const works = p
    ? references(p, guides)
    : guides.filter((g) => a.guideId && g.topic === a.guideId && g.kind === 'guide')
  const weight = (g: Item) => (p && pinned(g, p, start) ? 10 : 0) + preferences(g, data)
  works.sort((a, b) => weight(b) - weight(a) || publishedOrder(a, b))
  if (!p) return works.slice(0, limit)
  const targets = paths
    .filter((sub) => sub.parent === p.key && sub.category === '解谜')
    .map((sub) => card[sub.key])
  const first =
    mission?.jump != null
      ? mission.item
      : p.steps.length && data.progress[card[p.key].id] != null
        ? stageItem(p, start)
        : card[p.key]
  return [first, ...works.slice(0, 1), ...targets, ...works.slice(1)].slice(0, limit)
}

function ordinal(value: string) {
  const digits = '零一二三四五六七八九'
  if (/^\d+$/.test(value)) return Number(value)
  if (!value.includes('十')) return digits.indexOf(value)
  const [hi, lo] = value.split('十')
  return (hi ? digits.indexOf(hi) : 1) * 10 + (lo ? digits.indexOf(lo) : 0)
}
const numbered =
  /(?:第\s*([一二三四五六七八九十\d]+)\s*(?:步|关|场|阶段|个?遭遇战)|(?:老|遭遇战|主线|序章|前置|encounter|step)\s*([一二三四五六七八九十\d]+))/
const ordinals = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth']
function normalizeOrdinals(s: string) {
  return s.replace(
    /\b(first|second|third|fourth|fifth|sixth|seventh|eighth|\d+(?:st|nd|rd|th))\s+(encounter|step)\b/g,
    (_, n, kind) => kind + ' ' + (parseInt(n, 10) || ordinals.indexOf(n) + 1),
  )
}
function requestedStep(p: Path, q: string, words: string[]) {
  const number = q.match(numbered)
  if (number) {
    const target = ordinal(number[1] || number[2])
    const group =
      q.match(/序章|前置|主线/)?.[0] ||
      (p.category === '主线' && p.steps.some((s) => s.group === '主线') ? '主线' : '')
    return p.steps.findIndex((s) => s.num === target && (!group || s.group === group))
  }
  if (words.includes('尾王') && p.steps[0]?.group === '遭遇战') return p.steps.length - 1
  const name = norm(q + words.join(' '))
  return p.steps.findIndex((s) => {
    const boss =
      s.group === '遭遇战' && s.text.replace(/^(完成|击败|消灭|击杀|通关)/, '').replace(/遭遇战$/, '')
    const chapter = s.group === '原作分段' || s.group === '任务节点' ? s.text : undefined
    return [s.mission, boss, chapter, s.section?.language === '中文' ? s.section.title : undefined].some(
      (v) => v && norm(v).length >= 2 && name.includes(norm(v)) && norm(v) !== norm(p.name),
    )
  })
}

type Doc = {
  item: Item
  terms: Set<string>
  text: string
  title: string
  fields: string[]
  parts: string[]
}
const cache = new WeakMap<Item, Doc>()
function documentFor(item: Item) {
  const cached = cache.get(item)
  if (cached) return cached
  const fields = [
    item.title,
    item.category,
    ...item.tags,
    ...(item.aliases || []),
    item.topic || '',
    item.kind === 'build' ? '配装' : '',
    ...(item.sections || []).map((s) => s.title),
  ]
  const parts = chapters[item.id] || []
  const full = [fields.join(' '), ...parts, ...Object.values(item.pointers || {}).map((s) => s.quote)].join(
    ' ',
  )
  const terms = new Set(wordsOf(fold(expandClass(full))))
  if (terms.has('试炼')) terms.add('PvP')
  if (terms.has('宗师')) terms.add('日落')
  const entry = {
    item,
    terms,
    text: norm(full),
    title: norm(item.title),
    fields: fields.map(norm).filter((v) => v.length >= 2),
    parts,
  }
  cache.set(item, entry)
  return entry
}

export type GuideHit = {
  item: Item
  reasons: string[]
  part?: { title: string; url: string }
}
export type GuideMatches = {
  hits: GuideHit[]
  terms: string[]
  scope?: Path
  contextual: boolean
  notice?: string
}
function linkedPart(doc: Doc, p: Path | undefined, jump: number, query: string) {
  const s = p?.steps[jump]
  if (p && s) {
    const point = doc.item.pointers?.[stepId(p, s)]
    if (point) return { title: point.quote, url: point.url }
  }
  const i =
    s?.clip?.[0] === doc.item.id
      ? s.clip[1] - 1
      : s || !query
        ? -1
        : doc.parts.findIndex((title) => {
            const key = norm(title)
            return key.length >= 3 && (query.includes(key) || (query.length >= 3 && key.includes(query)))
          })
  if (doc.item.video && doc.parts[i]) {
    return {
      title: 'P' + (i + 1) + ' · ' + doc.parts[i],
      url: doc.item.video.split('?')[0] + '?p=' + (i + 1),
    }
  }
}

function queryParts(q: string) {
  const clean = q.replace(
    /命运\s*2|destiny\s*2|攻略|指南|教学|求助|帮我|推荐|请问|为什么|什么|如何|怎么|想要|在哪|一下|哪里|能不能|有没有|方法|视频|图文|分享|现在|适合|guide|how to/gi,
    ' ',
  )
  return [...new Set(clean.match(/[\p{Script=Han}]{2,}|[a-z0-9]{2,}/gu) || [])]
}
// Give exact multiword tags precedence over loose Chinese bigrams. Short Latin aliases
// must be whole words, so a search for "boss" does not match "ss" or "se".
function phraseScore(doc: Doc, raw: string, parts: string[]) {
  let best = 0
  const direct = doc.fields.some((key) => key === raw || (/[\u3400-\u9fff]/.test(key) && raw.includes(key)))
  if (direct) best = 9
  if (raw.length >= 2 && doc.text.includes(raw)) best = doc.title.includes(raw) ? 17 : 12
  for (const part of parts) {
    if (/^[a-z0-9]+$/.test(part)) continue
    if (doc.text.includes(part)) {
      best = Math.max(best, Math.min(15, part.length * 3) + (doc.title.includes(part) ? 3 : 0))
      continue
    }
    if (!/[\u3400-\u9fff]/.test(part)) continue
    let run = 0
    for (let i = 1; i < part.length; i++) {
      if (doc.text.includes(part.slice(i - 1, i + 1))) {
        run++
        best = Math.max(
          best,
          Math.min(14, run * 4) + (doc.title.includes(part.slice(i - run, i + 1)) ? 1 : 0),
        )
      } else run = 0
    }
  }
  return best
}

export function guideFormat(item: Item) {
  if (item.route) return '路线'
  if (item.video || item.videos?.length) return '视频'
  return item.url ? '图文' : '笔记'
}
function titleFormat(q: string) {
  if (/(?:不要|不想看|不看|排除)\s*(?:图文|文章|文字)/.test(q)) return '视频'
  if (
    /(?:不要|不想看|不看|排除)\s*视频|图文|文字版|文字攻略|看文章|只看文字|no videos?|written guide/.test(q)
  )
    return '图文'
  return /视频|b站|哔哩哔哩|\bvideos?\b/.test(q) ? '视频' : ''
}
const dedupe = (list: string[]) => [...new Set(list)]

/** Retrieve only navigable items. The client displays metadata and verified source links. */
export function lookupGuides(
  guides: Item[],
  raw: string,
  data: Data,
  session?: Session,
  limit = 24,
  restrictTo?: Path,
): GuideMatches {
  const q = normalizeOrdinals(fold(expandClass(raw.trim().slice(0, 160))))
  const key = norm(q)
  const empty: GuideMatches = { hits: [], terms: [], contextual: false }
  if ((!restrictTo && key.length < 2) || !key.length || limit < 1) return empty
  const words = wordsOf(q)
  const found = namedRoute(q)
  const build = words.includes('配装') || words.some((w) => roleNames.has(w))
  const named = found?.category === '主线' && build && !words.includes('剧情') ? undefined : found
  const askingCurrent =
    /当前(本|活动|副本|关)|这(里|关|个本|个副本|一关)|本关|刚进本|现在的本|current (dungeon|raid|activity)/.test(
      q,
    )
  const useCurrent =
    !named &&
    (askingCurrent ||
      numbered.test(q) ||
      (words.length > 0 &&
        words.every((w) => ['尾王', '红框', '隐藏宝箱', '解谜', '流程', '机制', '挑战', '收集'].includes(w))))
  const scope = restrictTo || named || (useCurrent ? activityPath(session) : undefined)
  const contextual = !!restrictTo || (!!scope && !named)
  if (restrictTo && named && named.key !== restrictTo.key && named.parent !== restrictTo.key) {
    return { hits: [], terms: [], scope, contextual, notice: '关键词指向其他活动，切换到全库继续查找。' }
  }
  const terms = dedupe([...(named ? [named.name] : []), ...words])
  const mode = titleFormat(q)
  if (!scope && askingCurrent) {
    const suggested = session ? recommendGuides(guides, session, data, limit) : []
    const hits = suggested
      .filter((t) => !mode || guideFormat(t) === mode)
      .map((item) => ({ item, reasons: ['当前活动'] }))
    return {
      hits,
      terms,
      contextual: true,
      notice: hits.length ? undefined : '未定位到当前活动的攻略，请输入副本或任务名。',
    }
  }
  const parts = queryParts(q)
  const chapterQuery = scope
    ? norm(queryParts(q.replace(routeNames.find((r) => r.path === scope)!.re, ' ')).join(' '))
    : key
  const mission =
    restrictTo && /当前(任务|主线|关卡|活动)|这(一)?关/.test(q) ? activityLocation(session)?.jump : undefined
  const requested = scope ? requestedStep(scope, q, words) : -1
  const step = requested >= 0 || numbered.test(q) ? requested : (mission ?? -1)
  if (scope && step < 0 && numbered.test(q)) {
    return {
      hits: [{ item: card[scope.key], reasons: ['查看步骤目录'] }],
      terms,
      scope,
      contextual,
      notice: '没有匹配这个编号的步骤，请核对主线、前置或遭遇战编号。',
    }
  }
  const pathsInScope = scope ? [scope, ...paths.filter((p) => p.parent === scope.key)] : []
  const sourceIds = new Set(pathsInScope.flatMap((p) => references(p, guides)).map((t) => t.id))
  const required = [
    words.filter((w) => roleNames.has(w)),
    words.filter((w) => elements.has(w) && build),
    words.filter((w) => ['加拉尔号角', '破冰者', '领航员', '全面爆发', '碎愿者', '合成感受器'].includes(w)),
  ].filter((group) => group.length)
  const profile = currentActivity(session) && session?.profile
  const role =
    currentActivity(session)?.role ?? profile?.characters.find((c) => c.id === profile.characterId)?.role
  const candidates: { hit: GuideHit; score: number }[] = []
  const priority = (key: string) =>
    roleNames.has(key) || elements.has(key) ? 14 : optional.has(key) ? 6 : 13
  const goal = scope?.steps[step]
  const encounter =
    goal?.group === '遭遇战' && goal.text.replace(/^(完成|击败|消灭|击杀|通关)/, '').replace(/遭遇战$/, '')
  for (const g of guides) {
    if (mode && guideFormat(g) !== mode) continue
    const doc = documentFor(g)
    if (required.some((group) => !group.some((k) => doc.terms.has(k)))) continue
    const linked = scope && sourceIds.has(g.id)
    const associated = scope && (linked || (!restrictTo && build && doc.text.includes(norm(scope.name))))
    if (scope && !associated) continue
    const matched = words.filter((t) => doc.terms.has(t))
    const phrase = phraseScore(doc, key, parts)
    if (!scope && !matched.length && phrase < 8) continue
    if (!scope && words.some((t) => !optional.has(t)) && !matched.some((t) => !optional.has(t)) && phrase < 9)
      continue
    const part = linkedPart(doc, scope, step, chapterQuery)
    if (
      restrictTo &&
      !askingCurrent &&
      !named &&
      step < 0 &&
      !mode &&
      !part &&
      !matched.length &&
      !doc.text.includes(key) &&
      phrase < 8
    )
      continue
    let score = phrase + preferences(g, data)
    for (const word of matched) score += priority(word)
    if (associated) score += linked ? 15 : 9
    if (step >= 0 && scope && pinned(g, scope, step)) score += 35
    if (step < 0 && part) score += 18
    if (
      encounter &&
      (doc.text.includes(norm(encounter)) || doc.text.includes('老' + '一二三四五六七八九十'[step]))
    )
      score += 20
    if (encounter && step !== scope!.steps.length - 1 && doc.terms.has('尾王')) score -= 10
    if (words.includes('配装') && g.kind === 'build') {
      score += 8
      if (role === g.category && !words.some((k) => roleNames.has(k))) score += 3
    }
    if (
      words.includes('新手') &&
      g.category === '新手' &&
      words.length === 1 &&
      /入坑|导航|第一课/.test(g.title)
    )
      score += 10
    if (words.includes('回归') && g.tags.includes('回归')) score += /回坑须知/.test(g.title) ? 17 : 7
    if (words.includes('锻造') && /如何|怎么|入门/.test(q) && /教学|怎么/.test(g.title)) score += 10
    const reasons = dedupe([...(associated ? [scope!.name] : []), ...matched])
    candidates.push({ hit: { item: g, reasons, part }, score })
  }
  const routes: GuideHit[] = []
  if (!scope && !mode && key.length >= 3) {
    for (const p of paths) {
      const index = p.steps.findIndex(
        (s) => s.section && (norm(s.text) === key || norm(s.section.title) === key),
      )
      if (index >= 0) routes.push({ item: stageItem(p, index), reasons: [p.name, '分步原作'] })
    }
  }
  if (scope) {
    for (const p of pathsInScope.slice(1)) {
      const pathWords = wordsOf(fold(p.name))
      const word = words.filter((k) => pathWords.includes(k))
      const exact = p.name.split(' · ').some((v) => key.includes(norm(v)))
      if (
        exact ||
        word.length ||
        (step >= 0 && p.steps.some((s) => s.clip && s.clip.join() === scope.steps[step].clip?.join()))
      ) {
        routes.push({ item: card[p.key], reasons: [scope.name, ...word] })
      }
    }
    const hit = {
      item: step >= 0 ? stageItem(scope, step) : card[scope.key],
      reasons: [contextual ? '当前活动' : scope.category],
    }
    if (step >= 0 || scope.category === '解谜') routes.unshift(hit)
    else if (
      !restrictTo ||
      askingCurrent ||
      named ||
      norm(scope.name).includes(key) ||
      words.some((w) => ['流程', '机制', '剧情', '解谜', '挑战', '收集', '红框', '隐藏宝箱'].includes(w))
    )
      routes.push(hit)
  }
  candidates.sort((a, b) => b.score - a.score || publishedOrder(a.hit.item, b.hit.item))
  const high = candidates[0]?.score || 0
  const originals = candidates.filter((c) => c.score >= high * (scope ? 0.24 : 0.52)).map((c) => c.hit)
  if (!scope && !originals.length && key.length >= 3 && /^[a-z]+$/.test(key)) {
    for (const item of search(guides, key, data.favs, 6)) originals.push({ item, reasons: ['拼音或别名'] })
  }
  const wantsSource =
    !!mode ||
    (step < 0 && !!originals[0]?.part) ||
    (scope &&
      step < 0 &&
      scope.category !== '解谜' &&
      words.some((w) => !['流程', '机制', '剧情', '突袭', '地牢'].includes(w)))
  const firstRoute = routes[0]?.item
  const lead = !wantsSource || (!mode && firstRoute?.category === '解谜')
  const hits = lead ? [...routes, ...originals] : [...originals, ...routes]
  const missing = words.filter(
    (w) =>
      ['T5', 'PvP', '无瑕', '催化', '隐藏宝箱', '单人', '锻造', '挑战', '红框', '聚焦'].includes(w) &&
      !hits.some((h) => h.reasons.includes(w)),
  )
  let notice
  if (scope && !originals.length && (mode || !goal?.section))
    notice = '索引里没有匹配的' + (mode || '原作') + '，可打开活动页查看资料。'
  else if (
    originals.length &&
    /不依赖|没有神器|本周|本赛季|当前版本|现版本|最新版本|without|this week/.test(q)
  )
    notice = '仅按目录查找相关原作。请在原作中核对版本和装备要求。'
  else if (originals.length && missing.length)
    notice = '未在索引中找到「' + missing.join('、') + '」的依据，以下为相关内容。'
  return { hits: hits.slice(0, limit), terms, scope, contextual, notice }
}

export function semanticSearch(guides: Item[], q: string, data: Data, session?: Session, limit = 12): Item[] {
  return lookupGuides(guides, q, data, session, limit).hits.map((hit) => hit.item)
}

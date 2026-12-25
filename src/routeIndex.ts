import source from './data/routes.json'
import { type Item, type Data, search } from './core'

export type Article = { title: string; site: string; url: string; language: string }
export type Objective = {
  english?: string
  section?: Article & { other?: Article }
  origin?: { title: string; url: string }
  id: string
  group: string
  num: number
  text: string
  objective?: string
  mission?: string
  targets?: { label: string; goal: number }[]
  clip?: [string, number]
}
export type Path = {
  key: string
  name: string
  category: string
  labels: string[]
  english?: string
  reference?: { title: string; url: string; section: string }
  art?: string
  old?: boolean
  description?: string
  parent?: string
  hashes: number[]
  refs: string[]
  steps: Objective[]
}
export const { paths, extra, chapters } = source as unknown as {
  paths: Path[]
  extra: Item[]
  chapters: Record<string, string[]>
}
export const book: Record<string, Path> = Object.fromEntries(paths.map((p) => [p.key, p]))
export const categories = ['主线', '地牢', '突袭', '解谜', '异域任务', '打击', '支线']
export const parentName = (p: Path) => (p.parent ? book[p.parent].name : '')
export const artUrl = (p: Path) => (p.art ? './activities/' + p.art.split('/').pop() : undefined)
export const label = (s: Objective) => s.group + ' ' + String(s.num).padStart(2, '0')
export const stepId = (p: Path, s: Objective) => p.key + '/' + s.id
export const position = (p: Path, data: Data) =>
  Math.max(0, Math.min(p.steps.length - 1, data.progress['path-' + p.key] || 0))
export const pathsAsItems: Item[] = paths.map((p) => ({
  id: 'path-' + p.key,
  route: p.key,
  category: p.category,
  title: p.name,
  kind: 'guide',
  topic: p.key,
  icon: artUrl(p),
  tags: [p.category === '解谜' ? '解密攻略' : '副本导航', ...p.labels],
  aliases: [
    parentName(p),
    p.english || '',
    ...p.labels,
    ...(p.category === '解谜' ? [p.name.split(' · ')[0], parentName(p) + '解密'] : []),
    ...(p.category === '主线' ? ['剧情', '战役'] : []),
    ...(p.category === '突袭' ? ['raid', '团本'] : []),
  ],
  summary:
    [
      parentName(p),
      p.steps.length ? p.steps.length + ' 步' : '',
      p.refs.length ? p.refs.length + ' 篇原作' : '',
      p.old ? '历史内容' : '',
    ]
      .filter(Boolean)
      .join(' · ') || 'Bungie 活动信息',
}))
export const card: Record<string, Item> = Object.fromEntries(pathsAsItems.map((t) => [t.route, t]))
const chinese = '一二三四五六七八九十'
const stages: Item[] = pathsAsItems.flatMap((t) => {
  const p = book[t.route!]
  return p.steps.map((s, i) => {
    const no = String(s.num)
    const boss =
      s.group === '遭遇战'
        ? ['老' + chinese[i], i === p.steps.length - 1 ? '尾王' : '', '第' + chinese[i] + '关']
        : []
    const keys = [
      '第' + no + '步',
      s.group + no,
      ...(s.num <= 10 ? ['第' + chinese[s.num - 1] + '步'] : []),
      ...boss,
    ].filter(Boolean)
    return {
      ...t,
      id: t.id + '#' + s.id,
      jump: i,
      title: p.name + ' · ' + label(s) + ' ' + (s.mission || s.text.split(/[。\n]/)[0].slice(0, 19)),
      summary: s.text,
      aliases: [
        s.mission || '',
        s.objective || '',
        s.english || '',
        s.section?.title || '',
        s.section?.other?.title || '',
        p.name + (s.text.split(/[。\n]/)[0] || '').slice(0, 35),
        ...keys,
        ...keys.map((k) => p.name + k),
        ...keys.map((k) => p.name + s.group + k),
        ...(s.mission ? [p.name + s.mission] : []),
      ],
    }
  })
})
export function resultsFor(q: string, all: Item[], favs: string[], limit = 60) {
  const base = search(all, q, favs, limit)
  if (q.trim().length < 2) return base
  const matches = search(stages, q, [], 50).filter((t) => {
    const p = book[t.route!]
    const k = q.toLowerCase().trim()
    return ![p.name, p.category, ...p.labels].some((v) => v.toLowerCase().includes(k))
  })
  if (!matches.length) return base
  const number = q.match(/第\s*(\d+|[一二三四五六七八九十])\s*步|老([一二三四五六七八九十])/)
  let picks = matches.slice(0, 6)
  if (number) {
    const key = number[1] || number[2]
    const local = Number(key) || chinese.indexOf(key) + 1
    picks = matches
      .filter((t) => {
        const s = book[t.route!].steps[t.jump!]
        return s.num === local && (!number[2] || s.group === '遭遇战')
      })
      .slice(0, 6)
    if (picks.some((t) => book[t.route!].steps[t.jump!].group === '主线'))
      picks = picks.filter(
        (t) =>
          book[t.route!].steps[t.jump!].group !== '序章' && book[t.route!].steps[t.jump!].group !== '前置',
      )
  }
  return search([...base, ...picks], q, favs, limit)
}
export const stepCount = (t?: Item) => (t?.route ? book[t.route].steps.length : t?.sections?.length || 0)
export function currentPath(hash?: number, topic?: string) {
  const exact = hash && paths.find((p) => !p.old && p.hashes.includes(hash))
  return exact ? card[exact.key] : topic ? card[topic] : undefined
}
export function references(p: Path, guides: Item[]) {
  return guides.filter(
    (g) =>
      p.refs.includes(g.id) ||
      g.assignments?.includes(p.key) ||
      (!g.sourceName && g.kind === 'guide' && (g.topic === p.key || g.tags.includes(p.name))),
  )
}

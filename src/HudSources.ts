import atlasData from './data/hud-atlas.json'
import type { Item } from './core'
import { chapters, references, stepId, type Path, type Objective } from './routeIndex'

export type HudLink = {
  title: string
  url: string
  caption: string
  kind: 'guide' | 'map' | 'tool' | 'reference'
}
type Atlas = { slug: string; anchors: Record<string, string>; charts: string[] }
const atlas: Record<string, Atlas> = atlasData

// These are public chapter and tool links. No maps or article contents are copied into the app.
export function chartLinks(path: Path, s?: Objective): HudLink[] {
  const key = path.parent || path.key
  const row = atlas[key]
  if (!row) return []
  const anchor = s && row.anchors[s.id]
  const chart = !!(s && row.charts.includes(s.id))
  const links: HudLink[] = [
    {
      url: 'https://atlas.ryndi.dev/activity/' + row.slug + (anchor ? '#' + anchor : ''),
      title: 'Endgame Atlas · ' + (anchor ? anchor.slice(4).replaceAll('-', ' ') : path.name),
      caption: chart ? '本关图解' : anchor ? '本关机制' : '活动总览',
      kind: chart ? 'map' : 'reference',
    },
  ]
  if (key === 'vow-of-disciple')
    links.unshift({
      title: '3 楼猫 · 门徒誓约高清符文与地图',
      url: 'https://game.3loumao.org/65107?language=zh',
      caption: '中文符文',
      kind: 'map',
    })
  if (key === 'last-wish') {
    links.unshift({
      title: '哔哩哔哩 · 最后一愿中文图标对照表',
      url: 'https://www.bilibili.com/read/cv4994927/',
      caption: '中文图标',
      kind: 'map',
    })
    links.push({
      title: 'Worlds of Destiny · Last Wish',
      url: 'https://worldsofdestiny.com/maps-and-infographics/last-wish-raid/',
      caption: '许愿墙',
      kind: 'map',
    })
  }
  if (key === 'salvations-edge' && (!s || anchor === 'enc-verity')) {
    links.unshift({
      title: '电玩帮 · 救赎边缘老四机制图文',
      url: 'https://www.vgover.com/news/106860',
      caption: '中文真理',
      kind: 'map',
    })
    links.push({
      title: 'Endgame Atlas · Verity helper',
      url: 'https://atlas.ryndi.dev/tools/verity',
      caption: '真理工具',
      kind: 'tool',
    })
  }
  return links
}

export function hudLinks(path: Path, s: Objective | undefined, guides: Item[]): HudLink[] {
  const chosen: HudLink[] = []
  const add = (url: string | undefined, title: string, caption: string, kind: HudLink['kind'] = 'guide') => {
    if (url && /^https:\/\/[^/\s]+\//.test(url) && !chosen.some((l) => l.url === url))
      chosen.push({ url, title: title.slice(0, 115), caption, kind })
  }
  if (s?.clip) {
    const [id, part] = s.clip
    if (/^bv-BV[A-Za-z0-9]{10}$/.test(id))
      add(
        'https://www.bilibili.com/video/' + id.slice(3) + '/?p=' + part,
        chapters[id]?.[part - 1] || '哔哩哔哩',
        '中文 P' + part,
      )
  }
  const sections = [s?.section, s?.section?.other]
  const works = references(path, guides)
  const point = s ? stepId(path, s) : ''
  for (const zh of [true, false]) {
    for (const row of sections)
      if (row && (row.language === '中文') === zh) {
        add(
          row.url,
          row.site + ' · ' + row.title,
          row.language + (/youtube\.com|bilibili\.com/.test(row.url) ? '视频' : '图文'),
        )
      }
    for (const guide of works) {
      const pointer = guide.pointers?.[point]
      if (pointer && (guide.language === '中文') === zh) {
        add(
          pointer.url,
          guide.title,
          (guide.language || '原作') + (pointer.part ? ' P' + pointer.part : guide.video ? '视频' : '图文'),
        )
      }
    }
  }
  if (!chosen.length) for (const g of works) add(g.url || g.video, g.title, '整篇原作', 'reference')
  return [
    ...chosen.slice(0, 2),
    ...chartLinks(path, s).filter((c) => !chosen.slice(0, 2).some((a) => a.url === c.url)),
  ]
}

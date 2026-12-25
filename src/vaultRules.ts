import type { OwnedItem, Roll, RollMatch, RollStatus, WishInfo } from './guardianTypes'

export type Plug = { hash: number; base: number; kind: string; name: string; active: boolean }
export type PerkColumn = { slot: number; plugs: Plug[] }
export type DetailedRoll = Roll & { columns?: PerkColumn[]; activeOnly?: boolean }
export type MatchedPerk = RollMatch['perks'][number] & { slot?: number | null; base?: number }

export function columns(roll?: DetailedRoll) {
  return roll?.columns || []
}

export const labels: Record<RollStatus | 'compare', string> = {
  god: 'God Roll',
  keep: '值得留',
  core: '双特性命中',
  compare: '重复待比较',
  review: '可拆候选',
  incomplete: '插槽信息不足',
  miss: '未命中',
  reference: '评级参考',
  unlisted: '清单未收录',
  protected: '已保护',
}
export const modes = { pve: 'PvE', pvp: 'PvP', any: '未分模式' }
export const recommended = (s: RollStatus) => s === 'god' || s === 'keep'

export function matchesRoll(roll: Roll | undefined, which: string) {
  if (!roll) return false
  if (which === 'compare') return !!roll.compareTo
  if (which === 'wishlist') return recommended(roll.status)
  if (which === 'pve' || which === 'pvp')
    return !!roll.examples?.some((e) => e.mode === which && recommended(e.level))
  if (which === 'switch' || which === 'ready') {
    const best = roll.examples?.[0]
    return (
      !!best &&
      recommended(best.level) &&
      best.perks.some((p) => p.state === 'available') === (which === 'switch')
    )
  }
  return roll.status === which
}

export function rollLabel(roll?: Roll) {
  if (!roll) return ''
  return [
    labels[roll.status],
    ...new Set(roll.examples?.filter((e) => recommended(e.level)).map((e) => modes[e.mode])),
    roll.compareTo ? labels.compare : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

export const markLabels: Record<string, string> = { star: '星标', later: '稍后检查' }
export const defaultExtra = {
  owner: '',
  slot: '',
  type: '',
  tier: '',
  element: '',
  ammo: '',
  mode: '',
  source: '',
  mark: '',
}
export type Extra = typeof defaultExtra

export function matchesExtra(r: OwnedItem, extra: Extra, mark: string) {
  if (extra.owner && extra.owner !== (r.location === '仓库' ? 'vault' : r.characterId)) return false
  if (extra.slot && r.slot !== extra.slot) return false
  if (extra.type && r.type !== extra.type) return false
  if (extra.tier && r.tier !== extra.tier) return false
  if (extra.element && !r.tags.includes(extra.element)) return false
  if (extra.ammo && !r.tags.includes(extra.ammo)) return false
  if (extra.mark && (extra.mark === 'none' ? !!mark : mark !== extra.mark)) return false
  if (extra.mode || extra.source) {
    // Source and mode must be backed by the same published combination.
    return !!r.roll?.examples?.some(
      (m) =>
        recommended(m.level) &&
        (!extra.mode || m.mode === extra.mode) &&
        (!extra.source || m.list === extra.source),
    )
  }
  return true
}

function cell(value: unknown) {
  const clean = String(value ?? '')
    .replace(/[\t\r\n]+/g, ' ')
    .trim()
  return /^[=+\-@]/.test(clean) ? "'" + clean : clean
}

export function vaultTable(
  items: OwnedItem[],
  location: (r: OwnedItem) => string,
  mark: (r: OwnedItem) => string,
  info?: WishInfo,
) {
  const rows = items.map((item) => {
    const roll = item.roll
    const negative = roll?.negative
    const match = roll?.examples?.[0]
    const origin = match?.list === 'aegis' ? info?.aegis : info?.source
    const links: string[] = []
    if (match && origin) links.push(origin + '#L' + match.line)
    if (negative && info) links.push(info.source + '#L' + negative.line)
    return [
      item.name,
      item.hash,
      location(item),
      item.slot,
      item.type,
      item.tier,
      item.quantity,
      item.light,
      item.locked ? '已锁定' : '',
      markLabels[mark(item)],
      rollLabel(roll),
      item.perks.join(' / '),
      columns(roll)
        .flatMap((c) => c.plugs.filter((p) => !p.active).map((p) => p.name))
        .join(' / '),
      match?.perks
        .filter((p) => p.state === 'available')
        .map((p) => p.name)
        .join(' / '),
      links.join(' / '),
    ]
  })
  return [
    [
      '物品',
      '版本编号',
      '位置',
      '部位',
      '类型',
      '品质',
      '数量',
      '光等',
      '锁定',
      '本机标记',
      '评价',
      '当前词条',
      '可切换词条',
      '对照组合需切换',
      '评价来源',
    ],
    ...rows,
  ]
    .map((row) => row.map(cell).join('\t'))
    .join('\r\n')
}

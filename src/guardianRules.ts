import { type Item, norm } from './core'
import type { OwnedItem } from './guardianTypes'

export function inventoryIndex(items: OwnedItem[], atlas: Item[]) {
  const entries = new Map(atlas.map((i) => [i.id, i]))
  // The API returns names that can be shared by basic and enhanced traits.
  // Link to the standard description unless the enhancement is unambiguous.
  const traits = new Map<string, Item>()
  for (const i of atlas) {
    if (i.category === '词条' && (!traits.has(i.title) || i.tags.includes('特性'))) traits.set(i.title, i)
  }
  const copies = new Map<string, OwnedItem[]>()
  const byEntry = new Map<Item, OwnedItem>()
  const rows = items.map((record, i) => {
    const ref = entries.get(record.atlasId || 'a-' + record.hash)
    const tags = Array.from(
      new Set(
        [
          ...(record.tags.length ? record.tags : ref?.tags || []),
          record.slot,
          record.tier,
          record.type,
          record.role,
        ].filter((tag): tag is string => !!tag),
      ),
    )
    const key = record.category === '武器' ? norm(record.name) + '/' + record.slot : ''
    if (key) {
      if (!copies.has(key)) copies.set(key, [])
      copies.get(key)!.push(record)
    }
    const names = record.perks.flatMap((p) => [p, ...(traits.get(p)?.aliases || [])])
    const entry: Item = {
      title: record.name,
      id: 'inv-' + (record.instanceId || 'stack-' + i),
      aliases: [...(ref?.aliases || []), ...names, ...Object.keys(record.stats)],
      tags: [...tags, record.location, ...(record.locked ? ['已锁定'] : [])],
      summary: names.join(' '),
      category: record.category,
      icon: record.icon || ref?.icon,
    }
    byEntry.set(entry, record)
    return { record, entry, ref, tags, key }
  })
  const byItem = new Map(rows.map((row) => [row.record, row]))
  return { rows, traits, copies, byEntry, byItem }
}

export type Inventory = ReturnType<typeof inventoryIndex>
export type RowInfo = Inventory['rows'][number]

// Character totals can include fragments, subclass bonuses or modifiers outside
// these item components. Never present the sum as a character sheet.
export function armorTotals(equipped: RowInfo[]) {
  const attributes = ['生命值', '职业', '近战', '手雷', '超能', '武器']
  const withStats = equipped.filter(({ record: r }) =>
    attributes.some((name) => Number.isFinite(r.stats[name])),
  )
  const totals = attributes.map((name) => {
    const values = withStats.map((row) => row.record.stats[name]).filter(Number.isFinite)
    return { name, value: values.length ? values.reduce((n, v) => n + v, 0) : null }
  })
  return { totals, count: withStats.length }
}

export function weaponComparison(a: RowInfo, b: RowInfo) {
  const count = a.record.perks.filter((p) => b.record.perks.includes(p)).length
  return '可见词条中有 ' + count + ' 个同名项。下方仅对比本次返回的属性。'
}
export function availableBuilds(guides: Item[], inventory: Inventory, role: string, characterId: string) {
  const usable = inventory.rows.filter(
    ({ record: r }) =>
      r.location !== '邮政' &&
      (!r.characterId || r.characterId === characterId) &&
      (!r.role || r.role === '通用' || r.role === role),
  )
  return guides
    .filter((i) => i.kind === 'build' && i.category === role)
    .map((guide) => {
      const text = [guide.title, ...guide.tags].join(' ')
      const relevant = usable.filter(
        ({ record: r, tags }) =>
          r.category === '装备' && tags.includes('异域') && !!r.name && text.includes(r.name),
      )
      const pieces = Array.from(new Set(relevant.map((r) => r.record.name)))
      const element = guide.tags.find((t) => ['电弧', '烈日', '虚空', '冰影', '缚丝', '棱镜'].includes(t))
      const matching = usable.filter(
        ({ record: r, tags }) => r.category === '武器' && element && tags.includes(element),
      )
      const gun =
        matching.find((r) => r.record.equipped) ||
        matching.find((r) => r.tags.includes('主要弹药')) ||
        matching[0]
      return {
        guide,
        pieces,
        element,
        gun,
        score: (pieces.length ? 4 : 0) + (gun ? 1 : 0) + (gun?.record.equipped ? 1 : 0),
      }
    })
    .sort((a, b) => b.score - a.score)
}

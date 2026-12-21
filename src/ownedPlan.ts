import type { Item, Plan } from './core'
import type { Profile, OwnedItem } from './guardianTypes'

export const stats = ['生命值', '职业', '近战', '手雷', '超能', '武器']
export const weapons = ['动能武器', '能量武器', '威能武器']
export const armor = ['头盔', '臂铠', '胸部护甲', '腿部护甲', '职业物品']
const slotOf = (item: OwnedItem) => (item.slot === '职业护甲' ? '职业物品' : item.slot)
const points = (item: OwnedItem, name: string) => Math.min(200, Math.max(0, item.stats[name] || 0))
const total = (item: OwnedItem) => stats.reduce((a, k) => a + points(item, k), 0)
const exotic = (item: OwnedItem) => item.tier === '异域'

// For each allowed exotic slot (or none), pick the best piece per slot.
// Maximizes the single chosen attribute. Other points are only a tie-breaker.
export function bestArmor(rows: OwnedItem[], focus: string) {
  const compare = (a: OwnedItem, b: OwnedItem) =>
    points(b, focus) - points(a, focus) || total(b) - total(a) || Number(b.equipped) - Number(a.equipped)
  const slots = armor.map((slot) =>
    rows.filter((r) => r.category === '装备' && slotOf(r) === slot && total(r) > 0).sort(compare),
  )
  const sets: OwnedItem[][] = []
  for (let i = -1; i < armor.length; i++) {
    const pieces = slots.map((bucket, k) => bucket.find((r) => exotic(r) === (i === k)))
    if (pieces.every((r): r is OwnedItem => !!r)) sets.push(pieces)
  }
  const sum = (group: OwnedItem[]) => group.reduce((n, r) => n + points(r, focus), 0)
  const score = (group: OwnedItem[]) => group.reduce((n, r) => n + total(r), 0)
  return sets.sort((a, b) => Math.min(200, sum(b)) - Math.min(200, sum(a)) || score(b) - score(a))[0]
}

export function fromInventory(p: Plan, profile: Profile, lookup: Map<string, Item>, focus?: string) {
  const selected = profile.characters.find((c) => c.id === profile.characterId)
  if (selected?.role !== p.role) throw Error('请先将方案职业切换为当前守护者的职业')
  const eligible = profile.items.filter((t) => {
    const def = lookup.get(t.atlasId || '')
    if (!def || !['已装备', '背包', '仓库'].includes(t.location)) return false
    if (t.location !== '仓库' && t.characterId !== profile.characterId) return false
    if (def.category !== t.category || def.tags.includes('异域') !== exotic(t)) return false
    if (t.category === '武器') return weapons.includes(t.slot) && def.tags.includes(t.slot)
    if (t.category !== '装备' || !armor.includes(slotOf(t))) return false
    return (
      (t.role === p.role || t.role === '通用') &&
      (def.tags.includes(p.role) || def.tags.includes('通用')) &&
      (p.element === '棱镜' || !def.tags.includes('棱镜'))
    )
  })
  const rows = focus
    ? bestArmor(eligible, focus)
    : eligible.filter((r) => r.equipped && r.characterId === profile.characterId)
  if (!rows?.length)
    throw Error(focus ? '可用护甲或属性不足五件，已保留原方案' : '没有能匹配图鉴的已穿戴装备')
  const picks = { ...p.picks }
  const result = armor.map(() => stats.map(() => 0))
  let missing = 0
  for (const key of focus ? armor : [...weapons, ...armor]) {
    const item = rows.find((r) => slotOf(r) === key)
    picks[key] = item?.atlasId || ''
    if (!item) {
      missing++
      continue
    }
    const index = armor.indexOf(key)
    if (index !== -1) {
      result[index] = stats.map((name) => points(item, name))
      if (!total(item)) missing++
    }
  }
  return { picks, stats: result, missing }
}

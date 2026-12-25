import type { Profile, OwnedItem } from './guardianTypes'
import { armor, stats } from './ownedPlan'

export const armorStats = stats
const slotOf = (i: OwnedItem) => (i.slot === '职业护甲' ? '职业物品' : i.slot)
const score = (i: OwnedItem) =>
  stats.map((key) => (Number.isFinite(i.stats[key]) ? Math.min(200, Math.max(0, i.stats[key])) : 0))
export function usableArmor(p: Profile) {
  const character = p.characters.find((c) => c.id === p.characterId)
  return p.items.filter(
    (i) =>
      !!character &&
      i.category === '装备' &&
      i.instanceId &&
      i.instanceId !== '0' &&
      i.quantity === 1 &&
      armor.includes(slotOf(i)) &&
      (i.role === character.role || i.role === '通用') &&
      (i.location === '仓库' ||
        (i.characterId === p.characterId && ['已装备', '背包'].includes(i.location))) &&
      score(i).some(Boolean),
  )
}
type Candidate = {
  items: OwnedItem[]
  totals: number[]
  points: number
  changes: number
  gap: number
  short: number
  exotic: boolean
}
const preference = (a: Candidate, b: Candidate) =>
  a.gap - b.gap || a.short - b.short || b.points - a.points || a.changes - b.changes
const limit = 1200
export function optimizeArmor(profile: Profile, goals: Record<string, number>, exoticId = '') {
  const eligible = usableArmor(profile)
  const selected = eligible.find((i) => i.instanceId === exoticId && i.tier === '异域')
  const want = stats.map((k) =>
    Number.isFinite(goals[k]) ? Math.max(0, Math.min(200, Math.round(goals[k]))) : 0,
  )
  const slots = armor.map((name) =>
    eligible.filter(
      (i) =>
        slotOf(i) === name && (!selected || (slotOf(selected) === name ? i === selected : i.tier !== '异域')),
    ),
  )
  const missing = armor.filter((_, n) => !slots[n].length)
  let trimmed = false
  const empty = {
    items: [] as OwnedItem[],
    totals: stats.map(() => 0),
    missing,
    trimmed,
    candidates: eligible.length,
  }
  if (missing.length || !want.some(Boolean) || (exoticId && !selected)) return empty

  // Each signature retains the highest raw point total with equivalent progress
  // towards all requested floors. Keep exotic and non-exotic paths separate.
  const initial: Candidate = {
    items: [],
    totals: stats.map(() => 0),
    exotic: false,
    points: 0,
    changes: 0,
    gap: 0,
    short: 0,
  }
  let paths = [initial]
  for (const slot of slots) {
    const pools = [new Map<string, Candidate>(), new Map<string, Candidate>()]
    const choices = slot.map((i) => ({ i, values: score(i), exotic: i.tier === '异域' }))
    for (const path of paths)
      for (const { i, values, exotic } of choices) {
        if (exotic && path.exotic) continue
        const used = exotic || path.exotic
        const pool = pools[Number(used)]
        const totals = values.map((v, n) => path.totals[n] + v)
        const deficits = want.map((v, n) => Math.max(0, v - totals[n]))
        const key = deficits.join(',')
        const points = totals.reduce((a, b) => a + b, 0)
        const changes = path.changes + Number(!i.equipped)
        const existing = pool.get(key)
        if (
          existing &&
          (existing.points > points || (existing.points === points && existing.changes <= changes))
        )
          continue
        pool.set(key, {
          items: [...path.items, i],
          totals,
          exotic: used,
          points,
          changes,
          gap: deficits.reduce((a, b) => a + b, 0),
          short: deficits.filter(Boolean).length,
        })
      }
    paths = pools.flatMap((pool) => {
      const options = [...pool.values()]
      if (options.length <= limit) return options
      trimmed = true
      return options.sort(preference).slice(0, limit)
    })
  }
  const winner = paths.sort(preference)[0]
  return winner ? { ...empty, items: winner.items, totals: winner.totals, trimmed } : { ...empty, trimmed }
}

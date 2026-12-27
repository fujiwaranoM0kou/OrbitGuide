import entries from './data/enemy-references.json'
import type { Item } from './core'

export type EnemySource = {
  attack: string
  weak?: string
  weakUrl?: string
  mechanic: string
  proof: string
  url: string
}
const facts: Record<string, EnemySource> = entries

export function enemySource(item: Item): EnemySource | undefined {
  if (item.category !== '敌人' || !item.id.startsWith('a-enemy-')) return
  const id = item.id.slice(8)
  if (Object.hasOwn(facts, id)) return facts[id]
}
export function withEnemyTerms(items: Item[]): Item[] {
  return items.map((item) => {
    const src = enemySource(item)
    if (!src) return item
    const terms = [...(item.aliases || []), src.attack, src.mechanic, src.proof]
    if (src.weak) terms.push(src.weak)
    return { ...item, aliases: [...new Set(terms)] }
  })
}

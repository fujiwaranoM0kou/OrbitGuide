import source from './data/field.json'
import checked from './data/encounter-steps.json'
import { book, card } from './routeIndex'

// An activity can include quests, bonus chests and unnamed encounters.
// Only a reviewed source title can identify a particular step.
export function encounterIndex(key: string, title: string): number | undefined {
  const i = (checked as Record<string, Record<string, number>>)[key]?.[title]
  return Number.isInteger(i) && book[key]?.steps[i] ? i : undefined
}
export function encounterItem(key: string, title: string) {
  const i = encounterIndex(key, title)
  return i == null ? card[key] : { ...card[key], jump: i }
}
export function encounterName(key: string, title: string) {
  const i = encounterIndex(key, title)
  if (i == null) return title
  const zh = book[key].steps[i].text.replace(/^完成|遭遇战$/g, '')
  return i + 1 + ' · ' + zh + (zh !== title ? ' · ' + title : '')
}
export type Drop = { hash: number; name: string; link?: string | null; armor: boolean; need: string }
export type Encounter = { title: string; items: Drop[] }
export type Cat = {
  title: string
  description: string
  goals: (string | number)[][]
  record: number
  objectives: number[]
}
type Recipe = { recipe: number; count: number | null; record?: number | null; objective?: number | null }
export const drops = source.drops as Record<string, Encounter[]>
export const craft = source.patterns as Record<number, Recipe>
export const catalysts = source.catalyst as Record<number, Cat>
export const origins = new Map<number, { key: string; title: string; need: string; index: number }[]>()
export const editions = new Map<string, Set<number>>()
export const fieldInfo: { checked?: number; warning?: boolean } = {}
function reindex() {
  origins.clear()
  editions.clear()
  for (const [key, groups] of Object.entries(drops)) {
    groups.forEach((g, index) => {
      for (const item of g.items) {
        const entries = origins.get(item.hash) || []
        entries.push({ key, title: g.title, need: item.need, index })
        origins.set(item.hash, entries)
        if (item.link) {
          const hashes = editions.get(item.link) || new Set<number>()
          hashes.add(item.hash)
          editions.set(item.link, hashes)
        }
      }
    })
  }
}
export function applyField(value: typeof source & typeof fieldInfo) {
  const keys = ['drops', 'patterns', 'catalyst', 'stats', 'sources'] as const
  if (!keys.every((k) => value[k] && typeof value[k] === 'object' && !Array.isArray(value[k]))) return
  for (const k of keys) {
    const dest = source[k] as Record<string, unknown>
    for (const id of Object.keys(dest)) delete dest[id]
    Object.assign(dest, value[k])
  }
  fieldInfo.checked = value.checked
  fieldInfo.warning = value.warning
  reindex()
}
reindex()

import type { Profile, OwnedItem } from './guardianTypes'
import { norm } from './core'
import { columns, type Plug } from './vaultRules'

export const locationKey = (i: OwnedItem) => (i.location === '仓库' ? 'vault' : i.characterId)
export const gearInstance = (i: OwnedItem) =>
  !!(i.instanceId && i.instanceId !== '0' && i.quantity === 1 && ['装备', '武器'].includes(i.category))
export const movableInstance = (i: OwnedItem) =>
  gearInstance(i) && i.transferStatus === 0 && ['背包', '仓库'].includes(i.location) && !i.equipped
export const sockets = (i: OwnedItem) => (columns(i.roll).length ? columns(i.roll) : i.socketColumns || [])
export type PerkTerm = { scope: string; alternatives: string[] }
export function perkTerm(term: string): PerkTerm | undefined {
  const match = /^(perk|enhanced|active|available):(.+)$/.exec(term)
  if (match) return { scope: match[1], alternatives: match[2].split('|').map(norm).filter(Boolean) }
}
// Bipartite matching. A trait and its alternative in the same socket
// cannot satisfy two different requirements at once.
export function matchesCombo(i: OwnedItem, terms: PerkTerm[]) {
  if (!terms.length) return true
  const groups = sockets(i)
  const known = new Set(groups.flatMap((c) => c.plugs.map((p) => norm(p.name))))
  const extra = [...new Set(i.perks.map(norm))].filter((p) => !known.has(p))
  const fits = (term: PerkTerm, p: Pick<Plug, 'kind' | 'name' | 'active'>) =>
    (term.scope === 'perk' ||
      (term.scope === 'enhanced' ? p.kind.startsWith('强化') : p.active === (term.scope === 'active'))) &&
    term.alternatives.some((v) => norm(p.name).includes(v))
  const choice = terms.map((t) => [
    ...groups.filter((c) => c.plugs.some((p) => fits(t, p))).map((c) => c.slot),
    ...extra.flatMap((name, n) => (fits(t, { name, kind: '', active: true }) ? [-1 - n] : [])),
  ])
  if (terms.length > groups.length + extra.length) return false
  const assigned = new Map<number, number>()
  function pair(n: number, seen: Set<number>): boolean {
    for (const slot of choice[n]) {
      if (seen.has(slot)) continue
      seen.add(slot)
      const prior = assigned.get(slot)
      if (prior == null || pair(prior, seen)) {
        assigned.set(slot, n)
        return true
      }
    }
    return false
  }
  return choice.every((_, n) => pair(n, new Set()))
}

export const batchLabels = { lock: '锁定', unlock: '解除锁定', move: '转移' }
export type BatchAction = keyof typeof batchLabels
export function packUsage(p: Profile, cid: string, slot: string) {
  const count = p.items.filter(
    (i) => i.slot === slot && i.characterId === cid && ['背包', '已装备'].includes(i.location),
  ).length
  const capacity = p.items.find((i) => i.slot === slot && i.slotCapacity)?.slotCapacity
  return { count, capacity }
}
const vaultSpace = (p: Profile) =>
  p.vaultUsed != null && p.vaultCapacity != null ? Math.max(0, p.vaultCapacity - p.vaultUsed) : null

export function planBatch(p: Profile, chosen: OwnedItem[], op: BatchAction, target = '') {
  const ready: OwnedItem[] = [],
    skipped: { item: OwnedItem; reason: string }[] = []
  const room = new Map<string, number>()
  const free = vaultSpace(p)
  let available = free
  const sorted =
    op === 'move'
      ? [...chosen].sort((a, b) => Number(b.location === '仓库') - Number(a.location === '仓库'))
      : chosen
  const seen = new Set<string>()
  function check(i: OwnedItem): string {
    if (!gearInstance(i) || seen.has(i.instanceId)) return '非独立物品或选择重复'
    seen.add(i.instanceId)
    if (i.location === '邮政' || i.location === '账号物品') return '不支持此位置'
    if (i.location !== '仓库' && !p.characters.some((c) => c.id === i.characterId)) return '无法确认所属角色'
    if (op !== 'move') return !i.lockable ? '不支持锁定' : i.locked === (op === 'lock') ? '状态已相同' : ''
    if (!target || (target !== 'vault' && !p.characters.some((c) => c.id === target))) return '未选目的地'
    if (locationKey(i) === target) return '已在目的地'
    if (!movableInstance(i)) return '已穿戴或不可转移'
    if (available === null) return '保险库容量未知'
    if (i.location !== '仓库' && available < 1) return '保险库无空位'
    if (target !== 'vault') {
      if (!i.slot || !i.slotCapacity) return '目标部位容量未知'
      const slots = room.get(i.slot) ?? i.slotCapacity - packUsage(p, target, i.slot).count
      if (slots <= 0) return '目标角色的' + i.slot + '已满'
      room.set(i.slot, slots - 1)
    }
    if (i.location === '仓库') available++
    if (target === 'vault') available--
    return ''
  }
  for (const i of sorted) {
    const reason = check(i)
    if (reason) skipped.push({ item: i, reason })
    else ready.push(i)
  }
  const requests =
    ready.length + ready.filter((i) => op === 'move' && target !== 'vault' && i.location !== '仓库').length
  const arg = {
    op,
    target: op === 'move' ? target : undefined,
    characterId: p.characterId,
    items: ready.map((i) => ({
      source: locationKey(i),
      instanceId: i.instanceId,
      location: i.location,
      hash: i.hash,
    })),
  }
  return { arg, ready, skipped, requests, free, available, room }
}

export function organize(
  p: Profile,
  source: string,
  target: string,
  reserve: number,
  mark: (i: OwnedItem) => string,
) {
  const isVault = source === 'vault'
  const candidates = p.items
    .filter(
      (i) =>
        locationKey(i) === source &&
        movableInstance(i) &&
        !i.locked &&
        !i.tracked &&
        i.tier !== '异域' &&
        !mark(i) &&
        !['god', 'keep', 'core'].includes(i.roll?.status || '') &&
        !['已塑形', '已强化', '大师杰作'].some((k) => i.tags.includes(k)),
    )
    .sort((a, b) => (a.light ?? Infinity) - (b.light ?? Infinity) || a.name.localeCompare(b.name, 'zh-CN'))
  const demand = new Map<string, number>()
  if (isVault) demand.set('保险库', Math.max(0, reserve - (vaultSpace(p) ?? reserve)))
  else
    for (const i of p.items) {
      if (i.characterId !== source || !gearInstance(i) || !i.slot || demand.has(i.slot)) continue
      const { count, capacity } = packUsage(p, source, i.slot)
      if (capacity && count) demand.set(i.slot, Math.max(0, Math.min(reserve, capacity) - capacity + count))
    }
  const needed = [...demand.values()].reduce((a, b) => a + b, 0)
  const remaining = new Map(demand)
  const filtered = isVault
    ? candidates
    : candidates.filter((i) => {
        const need = demand.get(i.slot) || 0
        if (!need) return false
        demand.set(i.slot, need - 1)
        return true
      })
  const chosen = planBatch(p, filtered, 'move', target).ready.filter((i) => {
    const key = isVault ? '保险库' : i.slot,
      n = remaining.get(key) || 0
    if (!n) return false
    remaining.set(key, n - 1)
    return true
  })
  return { chosen, remaining, needed }
}

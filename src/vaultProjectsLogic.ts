import type { OwnedItem, Profile, VaultGoal, VaultLoadItem } from './guardianTypes'
import { gearInstance, locationKey, planBatch, sockets } from './vaultPlanning'

export const gearSlots = [
  '动能武器',
  '能量武器',
  '威能武器',
  '头盔',
  '臂铠',
  '胸部护甲',
  '腿部护甲',
  '职业护甲',
]

// Exact version, exact socket assignment. Never mix choices from different copies or columns.
export function goalMatches(goal: VaultGoal, row: OwnedItem) {
  if (
    row.hash !== goal.hash ||
    row.category !== '武器' ||
    !gearInstance(row) ||
    row.location === '邮政' ||
    row.location === '账号物品'
  )
    return false
  const columns = sockets(row)
  if (goal.perks.length > columns.length) return false
  const occupied = new Map<number, number>()
  function pair(n: number, tried: Set<number>): boolean {
    const h = goal.perks[n].hash
    for (const col of columns) {
      if (tried.has(col.slot) || !col.plugs.some((p) => p.hash === h || p.base === h)) continue
      tried.add(col.slot)
      const prior = occupied.get(col.slot)
      if (prior === undefined || pair(prior, tried)) {
        occupied.set(col.slot, n)
        return true
      }
    }
    return false
  }
  return goal.perks.every((_, k) => pair(k, new Set()))
}
export const captureItem = (i: OwnedItem): VaultLoadItem => ({
  instanceId: i.instanceId,
  name: i.name,
  slot: i.slot,
  hash: i.hash,
  sockets: (i.loadoutSockets || []).map(({ slot, hash, name }) => ({ slot, hash, name })),
})
export const equipped = (p: Profile) =>
  p.items.filter(
    (i) => i.characterId === p.characterId && i.equipped && gearSlots.includes(i.slot) && gearInstance(i),
  )
export function planSet(p: Profile, targets: VaultLoadItem[], restore: boolean) {
  const selected = p.characters.find((c) => c.id === p.characterId)
  const worn = new Map(equipped(p).map((i) => [i.slot, i]))
  const lookup = new Map(p.items.map((i) => [i.instanceId, i]))
  const issues: string[] = []
  const manual: string[] = []
  const move: OwnedItem[] = []
  const slots = new Set<string>()
  const items = targets.flatMap((t) => {
    const r = lookup.get(t.instanceId)
    if (
      !r ||
      t.hash !== r.hash ||
      t.slot !== r.slot ||
      !gearInstance(r) ||
      !gearSlots.includes(r.slot) ||
      slots.has(r.slot)
    ) {
      issues.push(t.name + ' · 实例缺失或槽位重复')
      return []
    }
    slots.add(r.slot)
    if (r.category === '装备' && r.role !== selected?.role && r.role !== '通用')
      issues.push(r.name + ' · 职业不符')
    const source = locationKey(r)
    if (source !== p.characterId) move.push(r)
    else if (r.location === '背包' && r.canEquip === false) issues.push(r.name + ' · 当前无法穿戴')
    if (!['已装备', '背包', '仓库'].includes(r.location)) issues.push(r.name + ' · 请先移动至背包或仓库')
    worn.set(r.slot, r)
    const changes = restore
      ? t.sockets.flatMap((tgt) => {
          const current = r.loadoutSockets?.find((x) => x.slot === tgt.slot)
          if (current?.hash === tgt.hash) return []
          const eligible = current?.available.find((k) => k.hash === tgt.hash)
          if (!current || !eligible) {
            manual.push(r.name + ' · ' + tgt.name)
            return []
          }
          return [
            { slot: tgt.slot, hash: tgt.hash, before: current.hash, from: current.name, to: eligible.name },
          ]
        })
      : []
    return [
      {
        instanceId: r.instanceId,
        hash: r.hash,
        location: r.location,
        source,
        changes,
        wear: !r.equipped || source !== p.characterId,
      },
    ]
  })
  const plan = planBatch(p, move, 'move', p.characterId)
  for (const skipped of plan.skipped) issues.push(skipped.item.name + ' · ' + skipped.reason)
  for (const cat of ['武器', '装备'])
    if ([...worn.values()].filter((r) => r.category === cat && r.tier === '异域').length > 1)
      issues.push('含保留部位，异域' + cat + '超过一件')
  if (p.inventoryWarning) issues.push('库存数据不完整，请先同步')
  const swaps = items.filter((i) => i.wear).length
  const plugs = items.flatMap((i) => i.changes)
  return {
    issues,
    manual,
    swaps,
    transfers: plan.ready.length,
    plugs,
    requests: plan.requests + Number(!!swaps) + plugs.length,
    arg: { items, characterId: p.characterId },
  }
}

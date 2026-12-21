export type Activity = {
  name: string
  hash: number
  mode?: string
  guideId?: string
}

export type HistoryEntry = Activity & {
  playedAt: string
  completed?: boolean
  kills?: number
  deaths?: number
  assists?: number
  duration?: number
  instanceId?: string
}

export type OwnedItem = {
  hash: number
  instanceId: string
  name: string
  category: '武器' | '装备' | '其他'
  location: '已装备' | '背包' | '仓库' | '邮政' | '账号物品'
  icon?: string
  characterId?: string
  equipped: boolean
  locked: boolean
  lockable?: boolean
  quest?: boolean
  tracked?: boolean
  tags: string[]
  perks: string[]
  stats: Record<string, number>
  quantity: number
  light?: number
  atlasId?: string
  slot: string
  tier: string
  role?: string
  type?: string
}

export type GuardianCharacter = {
  id: string
  role: string
  light: number
  race: string
  emblem?: string
  lastPlayed: string
}

export type Profile = {
  updatedAt?: string
  loadouts?: { index: number; items: string[] }[]
  inventoryWarning?: string
  characters: GuardianCharacter[]
  characterId: string
  items: OwnedItem[]
  activity: Activity
  currencies: { name: string; quantity: number; icon?: string; hash: number }[]
  collections?: { obtained: number; total: number }
  records?: { completed: number; total: number; score?: number }
  milestones: { name: string; hash: number; endsAt?: string }[]
}

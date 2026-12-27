export type QuestEvidence = {
  itemHash: number
  source: 'CharacterProgressions' | 'ItemObjectives'
  tracked: boolean
  objectives: { objectiveHash: number; progress?: number; completionValue?: number }[]
}
export type Activity = {
  characterId?: string
  startedAt?: string
  questEvidence?: QuestEvidence[]
  role?: string
  mintedAt?: string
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

export type RollStatus =
  'god' | 'keep' | 'core' | 'reference' | 'miss' | 'unlisted' | 'review' | 'protected' | 'incomplete'
export type RollMode = 'pve' | 'pvp' | 'any'
export type RollSource = {
  title: string
  origin: string
  modes: RollMode[]
  god: RollMode[]
  tier?: string
  priority?: string
}
export type RollMatch = {
  level: RollStatus
  source: RollSource
  line: number
  list: 'dim' | 'aegis'
  mode: RollMode
  perks: { name: string; hash: number; state: 'active' | 'available' | 'missing' }[]
}
export type Roll = {
  status: RollStatus
  compareTo?: string
  examples?: RollMatch[]
  negative?: { source: RollSource; line: number }
}
export type WishInfo = {
  source: string
  revision: string
  aegis: string
  positive: number
  negative: number
  activeOnly: boolean
}

export type OwnedItem = {
  loadoutSockets?: {
    slot: number
    hash: number
    name: string
    kind: string
    available: { hash: number; name: string }[]
  }[]
  gearTier?: number | null
  socketColumns?: import('./vaultRules').PerkColumn[]
  activeOnly?: boolean
  roll?: Roll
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
  transferStatus?: number | null
  slotCapacity?: number | null
  canEquip?: boolean | null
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
  versionsOwned?: number
  fieldProgress?: Record<
    string,
    { complete?: boolean; goals: { hash: number; value: number; total: number }[] }
  >
  emptyLoadouts?: number[]
  wishlist?: WishInfo
  wishlistError?: string
  updatedAt?: string
  loadouts?: { index: number; items: string[]; itemIds?: string[]; plugs?: string[] }[]
  inventoryWarning?: string
  vaultUsed?: number
  vaultCapacity?: number
  characters: GuardianCharacter[]
  characterId: string
  items: OwnedItem[]
  activity: Activity
  currencies: { name: string; quantity: number; icon?: string; hash: number }[]
  collections?: { obtained: number; total: number }
  records?: { completed: number; total: number; score?: number }
  milestones: { name: string; hash: number; endsAt?: string }[]
}

export type VaultGoal = {
  id: string
  hash: number
  name: string
  perks: { hash: number; name: string }[]
  mode: RollMode
}
export type VaultLoadItem = {
  instanceId: string
  hash: number
  name: string
  slot: string
  sockets: { slot: number; hash: number; name: string }[]
}
export type VaultSet = {
  id: string
  name: string
  characterId: string
  items: VaultLoadItem[]
  subclass?: { name: string; perks: string[] }
  updated: string
}

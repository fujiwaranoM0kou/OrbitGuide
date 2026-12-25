import { rpc } from './core'

export async function localIndex(name: 'atlas.json' | 'perk-pools.json', bundle: string) {
  const raw = await rpc('index', name)
  if (raw) return JSON.parse(raw)
  const response = await fetch(bundle)
  if (!response.ok) throw Error('无法读取内置索引')
  return response.json()
}

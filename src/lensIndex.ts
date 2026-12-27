import raw from './data/objective-aliases.json'
import { book, paths, type Path, type Objective } from './routeIndex'

export type Alias = {
  lang: string
  text: string
  kind: 'quest' | 'objective' | 'screen' | 'record'
  source: string
  conflicts: string[]
  location?: string
}
export type Target = {
  path: string
  step: string
  status: 'unique' | 'ambiguous' | 'manual'
  questHash?: number
  objectiveHashes: number[]
  aliases: Alias[]
}
export type Hit = {
  path: Path
  index: number
  step: Objective
  matched: string
  reason: string
  score: number
  manual: boolean
  conflicts: number
}
export const lensTargets = raw.steps as unknown as Target[]
export const indexedPaths = paths.filter((p) => !p.old && lensTargets.some((t) => t.path === p.key))
export const trials = ['new-light', 'witch-ritual', 'vault-of-glass', 'prophecy']
const plain = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
const len = (s: string) => (/[\u3400-\u9fff]/u.test(s) ? 2 : 5)
const pairs = (s: string) =>
  new Set(Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2)))
const significant = (s: string) =>
  s
    .match(
      /\d+|左|右|上方|下方|之前|之后|不要|禁止|不得|不能|不再|left|right|never|without|before|after|donot|dont/g,
    )
    ?.join('/') || ''
export function cleanReading(text: string) {
  // Bound work before any comparisons. No link in a reading is ever opened or sent to an agent.
  return text
    .slice(0, 1800)
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .trim()
}
const rows = lensTargets.flatMap((t) => {
  const path = book[t.path]
  if (!path || path.old) return []
  const index = path.steps.findIndex((s) => s.id === t.step)
  if (index < 0) return []
  const step = path.steps[index],
    aliases = new Map<string, { manual: boolean; original: string; key: string; conflicts: number }>()
  function add(original: string | undefined, manual: boolean, conflicts = 0) {
    if (!original) return
    const key = plain(original)
    if (key.length < len(key) || key.length > 320 || /^\d+$/.test(key)) return
    const prev = aliases.get(key)
    if (!prev || (prev.manual && !manual) || (prev.manual === manual && prev.conflicts < conflicts))
      aliases.set(key, { original, key, manual, conflicts })
  }
  for (const a of t.aliases) add(a.text, a.kind === 'record', a.conflicts?.length ?? 0)
  const manual = path.category !== '主线'
  add(step.text, manual)
  add(step.mission, manual)
  add(step.objective, manual)
  add(step.english, true)
  if (manual) add(step.text.replace(/^完成|遭遇战$/g, ''), true)
  return [
    {
      path,
      step,
      index,
      terms: Array.from(aliases.values()).map((a) => ({
        ...a,
        bigrams: pairs(a.key),
        specific: significant(a.key),
      })),
    },
  ]
})
export function searchTargets(rawText: string, scope = ''): Hit[] {
  const raw = cleanReading(rawText)
  const lines = raw
    .split(/\n/)
    .slice(0, 24)
    .filter((s) => !/(?:https?:\/\/|www\.)/i.test(s))
    .map(plain)
    .filter(
      (s) =>
        s.length >= len(s) &&
        !/^(\d+|完成|任务|目标|继续|进度|击败|收集|当前任务|当前目标|objective|quest|mission|complete|defeat|collect)$/.test(
          s,
        ),
    )
  const parts = [...new Set([...lines, ...(lines.length > 1 ? [lines.join('')] : [])])].map((text) => ({
    text,
    bigrams: pairs(text),
    specific: significant(text),
  }))
  if (!parts.length) return []
  const hits: Hit[] = []
  for (const row of rows) {
    if (scope && scope !== row.path.key) continue
    let best: Hit | undefined
    for (const term of row.terms) {
      for (const part of parts) {
        const { key } = term,
          { text } = part
        let score = 0,
          reason = ''
        if (
          key !== text &&
          term.specific !== part.specific &&
          (/(?:不要|不得|不能|不再|禁止|never|without|donot|dont)/u.test(key + text) ||
            (!!part.specific && !!term.specific))
        )
          continue
        if (text === key) {
          score = 100
          reason = '文字相同'
        } else if (text.includes(key) && key.length >= Math.max(3, len(key))) {
          score = 86 + Math.min(10, key.length / 3)
          reason = '找到目标短语'
        } else if (
          key.includes(text) &&
          text.length >= len(text) &&
          (text.length >= 4 || term.manual || key.length <= 8)
        ) {
          score = 68 + (20 * text.length) / key.length
          reason = '部分文字相符'
        } else if (
          Math.min(text.length, key.length) >= 5 &&
          Math.abs(key.length - text.length) <= Math.max(2, key.length * 0.3) &&
          term.specific === part.specific
        ) {
          let common = 0
          for (const gram of term.bigrams) if (part.bigrams.has(gram)) common++
          const overlap = (2 * common) / (part.bigrams.size + term.bigrams.size)
          if (overlap >= 0.65) {
            score = 42 + overlap * 36
            reason = '近似文字，核对错字'
          }
        }
        if (!score) continue
        if (term.manual) score -= 6
        if (!best || score > best.score)
          best = {
            path: row.path,
            index: row.index,
            step: row.step,
            matched: term.original,
            manual: term.manual,
            conflicts: term.conflicts,
            reason: term.manual ? '章节名参考 · 需手选' : reason,
            score,
          }
      }
    }
    if (best) hits.push(best)
  }
  return hits.sort((a, b) => b.score - a.score || a.index - b.index)
}
export function describeMatch(hits: Hit[]) {
  if (!hits.length) return '未找到对应步骤'
  if (hits.filter((h) => h.score >= hits[0].score - 5).length > 1 || hits[0].conflicts > 0)
    return '多个步骤相似，需确认'
  return hits[0].manual ? '章节名参考，需手选' : '找到候选，需确认'
}

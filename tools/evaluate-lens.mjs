import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { createServer } from 'vite'

const root = path.resolve(import.meta.dirname, '..')
const [manifest, split = 'debug'] = process.argv.slice(2)
const smoke = manifest === '--smoke'
const usage = 'node tools/evaluate-lens.mjs <labels.jsonl> [debug|acceptance] 或 --smoke'
const splits = ['debug', 'acceptance']
const cases = ['standard', 'repeat', 'blank', 'wipe', 'checkpoint', 'boss', 'language', 'resolution']
const python = String.raw`
import base64, json, sys, time
from backend.local_ocr import recognize
image = base64.b64encode(sys.stdin.buffer.read()).decode("ascii")
start = time.perf_counter()
result = recognize(image, sys.argv[1])
elapsed = (time.perf_counter() - start) * 1000
if not result["ok"] and not result["error"].startswith("没有识别到文字"):
    sys.exit(2)
print(json.dumps([result["text"], elapsed]))
`

class InputError extends Error {}
function check(ok, reason) {
  if (!ok) throw new InputError(reason)
}

function read(file, line) {
  try {
    const info = lstatSync(file)
    if (info.isFile() && info.size > 0 && info.size <= 8 * 1024 * 1024) return readFileSync(file)
  } catch {
    /* Do not disclose the local path. */
  }
  throw new InputError(line + '无法读取文件，请检查权限、类型和 8 MiB 限制')
}
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
function samples(lens) {
  if (smoke) return [{ file: path.join(root, 'docs/agenda.png'), language: 'zh-CN', line: '示例图' }]
  const source = path.resolve(manifest)
  check(/^[a-z]:\\/i.test(source) && /\.jsonl$/i.test(source), usage)
  const sessions = new Map(),
    seen = new Map(),
    selected = []
  const targets = new Set(lens.lensTargets.map((t) => t.path + '/' + t.step))
  const lines = read(source, '清单')
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
  for (const [i, raw] of lines.entries()) {
    if (!raw.trim()) continue
    const line = '第 ' + (i + 1) + ' 行：'
    let row
    try {
      row = JSON.parse(raw)
    } catch {
      throw new InputError(line + 'JSON 无效')
    }
    check(row?.authorized === true && splits.includes(row.split), line + '请核对授权和分组')
    const { session, image, language = 'auto', scenario = 'standard', scope = '', step } = row
    check(typeof session === 'string' && /^[a-z0-9_-]{1,64}$/.test(session), line + '场次编号无效')
    check(!sessions.has(session) || sessions.get(session) === row.split, line + '同场次混入不同分组')
    sessions.set(session, row.split)
    check(
      typeof image === 'string' && /^[\p{L}\p{N}_ -][\p{L}\p{N}_. -]*\.(png|jpe?g)$/iu.test(image),
      line + '仅允许清单同目录下的 PNG/JPEG 文件名',
    )
    check(
      ['auto', 'zh-CN', 'en-US'].includes(language) && cases.includes(scenario),
      line + '语言或场景无效',
    )
    check(scope === '' || lens.indexedPaths.some((p) => p.key === scope), line + '检索范围无效')
    check(
      step === null ||
        (typeof step === 'string' && typeof row.path === 'string' && targets.has(row.path + '/' + step)),
      line + '请核对路线和步骤编号',
    )
    const file = path.join(path.dirname(source), image)
    const hash = digest(read(file, line))
    check(!seen.has(hash), line + '图片与第 ' + seen.get(hash) + ' 行重复，请去重')
    seen.set(hash, i + 1)
    if (row.split === split)
      selected.push({ line, file, language, scope, session, scenario, step, path: row.path, hash })
  }
  check(selected.length, '所选分组无样本')
  return selected
}

function evaluate(s, lens) {
  const bytes = read(s.file, s.line)
  check(smoke || digest(bytes) === s.hash, s.line + '图片在评测期间发生变化')
  const result = spawnSync(
    path.join(root, '.venv/Scripts/python.exe'),
    ['-B', '-X', 'utf8', '-c', python, s.language],
    { cwd: root, input: bytes, encoding: 'utf8', timeout: 30000, windowsHide: true },
  )
  check(result.status === 0, s.line + 'OCR 失败，请核对 .venv、语言组件与图片尺寸或格式')
  const [text, ocrMs] = JSON.parse(result.stdout)
  const start = performance.now()
  // The uncropped app demo has more than 24 lines. Select its mission line only in smoke mode.
  const reading = smoke ? (text.split('\n').find((line) => line.includes('守护者的诞生')) ?? '') : text
  const hits = lens.searchTargets(reading, s.scope)
  const ms = ocrMs + performance.now() - start
  const first = hits[0]
  const matches = (h) => h.path.key === s.path && h.step.id === s.step
  return {
    session: s.session,
    scenario: s.scenario,
    positive: s.step !== null,
    ms,
    read: !!text,
    candidate: !!first,
    top1: !!first && matches(first) && first.score !== hits[1]?.score,
    top1WithTies: hits.some((h) => h.score === first.score && matches(h)),
    top2: hits.slice(0, 2).some(matches),
    manual: !!first?.manual,
    ambiguous: !!first && (first.conflicts > 0 || hits[1]?.score >= first.score - 5),
  }
}

function metrics(rows) {
  const positives = rows.filter((r) => r.positive),
    negatives = rows.filter((r) => !r.positive)
  const rate = (key, group = positives) => {
    const count = group.filter((r) => r[key]).length
    return {
      count,
      total: group.length,
      percent: group.length ? +((100 * count) / group.length).toFixed(2) : null,
    }
  }
  const times = rows.map((r) => r.ms).sort((a, b) => a - b)
  const percentile = (q) => +times[Math.ceil(times.length * q) - 1].toFixed(1)
  return {
    sessions: new Set(rows.map((r) => r.session)).size,
    frames: rows.length,
    ocrRead: rate('read', rows),
    candidateCoverage: rate('candidate'),
    allCandidateCoverage: rate('candidate', rows),
    top1: rate('top1'),
    top1WithTies: rate('top1WithTies'),
    top2: rate('top2'),
    manual: rate('manual'),
    ambiguous: rate('ambiguous'),
    falseCandidate: rate('candidate', negatives),
    latencyMs: { p50: percentile(0.5), p95: percentile(0.95) },
  }
}

async function main() {
  check(manifest && splits.includes(split) && process.argv.length <= (smoke ? 3 : 4), usage)
  const vite = await createServer({
    root,
    configFile: false,
    logLevel: 'silent',
    server: { middlewareMode: true, watch: null, hmr: false },
    optimizeDeps: { noDiscovery: true },
  })
  try {
    const lens = await vite.ssrLoadModule('/src/lensIndex.ts')
    const rows = samples(lens).map((s) => evaluate(s, lens))
    if (smoke) {
      check(rows[0].read && rows[0].candidate, '示例未读到文字或候选')
      console.log('星轨界面示例通过 OCR 和候选检索，不计入游戏评测。')
      return
    }
    const byScenario = {}
    for (const group of cases) {
      const part = rows.filter((r) => r.scenario === group)
      if (part.length) byScenario[group] = metrics(part)
    }
    console.log(JSON.stringify({ split, overall: metrics(rows), byScenario }, null, 2))
  } finally {
    await vite.close()
  }
}
main().catch((e) => {
  console.error(e instanceof InputError ? e.message : '评测失败，请核对本地环境和依赖。')
  process.exitCode = 1
})

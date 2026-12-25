import { useEffect, useState, useRef } from 'react'
import {
  BookOpen,
  CircleCheck,
  CircleHelp,
  Copy,
  Settings2,
  FileSearch,
  ListChecks,
  Play,
  Square,
  ChevronRight,
  Video,
  Search,
  ShieldCheck,
  LoaderCircle,
  TriangleAlert,
  X,
  Globe2,
} from 'lucide-react'
import { rpc, type Item } from './core'
import { paths, book, card, categories, parentName } from './routeIndex'
import { Title, LinkBtn, useApp } from './ui'
import './discovery.css'
import { Weekly } from './Weekly'

type Topic = { id: string; label: string; query: string }
type Config = {
  deepseek: boolean
  officialModels: string[]
  url: string
  model: string
  hasKey: boolean
  hasSearch: boolean
}
type Status = 'known' | 'ready' | 'review'
type Work = {
  id: string
  url: string
  title: string
  site: string
  lang: string
  medium: string
  category: string
  author: string
  published: string
  status: Status
  reasons: string[]
  tags: string[]
  tasks: string[]
  evidence: Record<string, [string, string]>
  ai?: { tags: string[]; quote: string; verdict: string }
}
type Report = {
  engine?: string
  finished: string
  model: string
  seen: number
  excluded: number
  merged: number
  checked: number
  rows: Work[]
  errors: { task: string; reason: string; site: string }[]
  tasks: { id: string; state: string; total: number; new: number; foreign: number }[]
  usage: {
    pages: number
    models: number
    credits: number
    prompt: number
    completion: number
    search: number
    unknown: number
    unknownSearch: number
  }
}
type State = {
  tasks: Topic[]
  settings: Config
  busy: boolean
  progress?: { label: string; done: number; total: number; pages: number; found: number; models: number }
  failure?: string
  report?: Report
  error?: string
}
const statuses = { ready: '建议收录', review: '待审核', known: '库中已有' }
const tabs = ['检索计划', '预览报告', '服务配置', '每周更新与审核']
const icons = [ListChecks, FileSearch, Settings2, ShieldCheck]

function Services({
  cfg,
  save,
  busy,
}: {
  cfg: Config
  save: (action: string, data?: object) => Promise<boolean>
  busy: boolean
}) {
  const [official, preset] = useState(!cfg.hasKey || (cfg.deepseek && cfg.officialModels.includes(cfg.model)))
  const [url, endpoint] = useState(cfg.url),
    [model, name] = useState(cfg.model)
  const [choice, choose] = useState(
    cfg.officialModels.includes(cfg.model) ? cfg.model : cfg.officialModels[0],
  )
  const [key, secret] = useState(''),
    [tv, token] = useState('')
  const [ask, confirm] = useState(false),
    [verified, mark] = useState(false)
  const { toast } = useApp()
  const reused = cfg.hasKey && (official ? cfg.deepseek : cfg.url === url)
  async function submit(action: 'save' | 'verify' | 'clear') {
    const clear = action === 'clear'
    const provider = official ? 'deepseek' : 'custom'
    const searchOnly = official && !cfg.hasKey && !key && !!tv && action === 'save'
    const payload = searchOnly
      ? { tavily: tv }
      : { provider, url: official ? '' : url, model: official ? choice : model, key, tavily: tv }
    if (await save(action, clear ? {} : payload)) {
      secret('')
      token('')
      confirm(false)
      mark(action === 'verify')
      if (clear) {
        endpoint('')
        name('')
        preset(true)
        choose(cfg.officialModels[0])
      }
      toast(
        clear
          ? '已清除攻略服务配置'
          : action === 'verify'
            ? 'DeepSeek 模型列表验证通过，配置已加密保存'
            : '配置已加密保存，尚未验证',
      )
    }
  }
  return (
    <div className="dsConfig panel">
      <h2>
        <Settings2 />
        模型与搜索服务
      </h2>
      <p>公开网页检索与本地分类无需密钥。外部服务按检索计划中的选择调用。</p>
      <form
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault()
          void submit(official ? 'verify' : 'save')
        }}
        onChange={() => {
          mark(false)
          confirm(false)
        }}
      >
        <label>
          服务商
          <select
            disabled={busy}
            value={official ? 'ds' : 'custom'}
            onChange={(e) => {
              preset(e.target.value === 'ds')
              secret('')
            }}
          >
            <option value="ds">DeepSeek 官方</option>
            <option value="custom">自定义 · OpenAI 兼容接口</option>
          </select>
        </label>
        {official ? (
          <>
            <label>
              复核模型
              <select disabled={busy} value={choice} onChange={(e) => choose(e.target.value)}>
                {cfg.officialModels.map((m) => (
                  <option key={m} value={m}>
                    {m === 'deepseek-flash' ? 'Flash · 日常分类' : 'Pro · 复杂判断'}　{m}
                  </option>
                ))}
              </select>
            </label>
            <label>
              DeepSeek API Key
              <input
                disabled={busy}
                type="password"
                autoComplete="new-password"
                value={key}
                onChange={(e) => secret(e.target.value)}
                placeholder={reused ? '已加密保存 · 留空沿用' : '仅在本机输入 DeepSeek 密钥'}
              />
            </label>
            <div className="dsProviderNote">
              <div>
                <ShieldCheck size={17} />
                <b>api.deepseek.com</b>
                <LinkBtn url="https://platform.deepseek.com/api_keys">获取密钥</LinkBtn>
                <LinkBtn url="https://api-docs.deepseek.com/zh-cn/quick_start/pricing/">官方价格</LinkBtn>
              </div>
              <small>
                模型复核和 DeepSeek
                网页补搜共用密钥，分别计费。验证只查询模型列表，不提交攻略，也不会发起搜索。
              </small>
              {verified && (
                <div role="status">
                  <CircleCheck size={16} />
                  密钥及模型已验证。前往「检索计划」选择要启用的服务。
                </div>
              )}
            </div>
          </>
        ) : (
          <>
            <label>
              兼容 OpenAI 的基础地址
              <input
                value={url}
                disabled={busy}
                onChange={(e) => {
                  endpoint(e.target.value)
                  secret('')
                }}
                placeholder="HTTPS 地址，含版本路径"
              />
            </label>
            <label>
              模型名称
              <input
                value={model}
                disabled={busy}
                onChange={(e) => name(e.target.value)}
                placeholder="服务商提供的模型 ID"
              />
            </label>
            <label>
              模型 API Key
              <input
                value={key}
                disabled={busy}
                type="password"
                autoComplete="new-password"
                onChange={(e) => secret(e.target.value)}
                placeholder={reused ? '已保存 · 留空沿用' : '输入此地址对应的密钥'}
              />
            </label>
            <small>使用 Chat Completions 接口。切换地址时，请重新输入对应服务商的密钥。</small>
          </>
        )}
        <details className="dsOptional">
          <summary>其他搜索服务 · Tavily {cfg.hasSearch ? '（已配置）' : '（选填）'}</summary>
          <label>
            Tavily API Key
            <input
              value={tv}
              disabled={busy}
              type="password"
              autoComplete="new-password"
              onChange={(e) => token(e.target.value)}
              placeholder={cfg.hasSearch ? '已保存 · 留空沿用' : '使用 DeepSeek 时无需填写'}
            />
          </label>
        </details>
        <small>
          密钥由 Windows 当前用户加密保管。复核只发送主题、原题、部分简介和标签，搜索仅发送预设查询。
        </small>
        <div className="dsActions">
          <button className="primary" disabled={busy} type="submit">
            {busy ? '处理中…' : official ? '验证并保存' : '保存配置'}
          </button>
          {official && (
            <button type="button" className="btn" disabled={busy} onClick={() => void submit('save')}>
              仅保存
            </button>
          )}
          {(cfg.hasKey || cfg.hasSearch) && (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => (ask ? void submit('clear') : confirm(true))}
            >
              {ask ? '确认清除两项配置' : '清除配置'}
            </button>
          )}
          {ask && (
            <button className="btn" type="button" onClick={() => confirm(false)}>
              取消
            </button>
          )}
        </div>
      </form>
    </div>
  )
}

const activityOptions = paths.map((p) => ({
  id: 'path-' + p.key,
  label: p.category + ' · ' + [parentName(p), p.name].filter(Boolean).join(' · '),
  query: p.name,
}))
function CollectWork({ w }: { w: Work }) {
  const { data, save, open, guides, toast } = useApp()
  const key = w.tasks.find((t) => t.startsWith('path-'))?.slice(5)
  if (!key || !book[key]) return null
  const p = book[key]
  const existing = guides.find((g) => g.id === w.id)
  const found = existing && (existing.assignments?.includes(key) || p.refs.includes(w.id))
  async function add() {
    if (!key || !w.url || !w.published) return
    const video = w.medium === '视频'
    const g: Item = {
      id: w.id,
      title: w.title,
      kind: 'guide',
      topic: key,
      category: p.category === '主线' ? '剧情' : p.category,
      summary: [w.author, w.site, w.published].filter(Boolean).join(' · '),
      url: w.url,
      ...(video ? { video: w.url, videos: [{ url: w.url, title: w.title }] } : {}),
      tags: w.tags,
      sourceName: w.site,
      language: w.lang,
      published: w.published,
      author: w.author,
      ...existing,
      assignments: [...(existing?.assignments || []), key],
    }
    await save('custom', [g, ...data.custom.filter((c) => c.id !== g.id)])
    toast('已收录到「' + p.name + '」')
  }
  return (
    <div className="path-links">
      {found ? (
        <button className="btn" onClick={() => open(card[key])}>
          查看「{p.name}」
        </button>
      ) : (!existing || (!existing.managed && existing.assignments)) && w.url && w.published ? (
        <button className="btn" onClick={() => void add()}>
          核对后收录到「{p.name}」
        </button>
      ) : existing ? (
        <button className="btn" onClick={() => open(existing)}>
          查看库中原作
        </button>
      ) : null}
    </div>
  )
}
function Results({ report: r, topics }: { report: Report; topics: Topic[] }) {
  const [kind, filter] = useState<Status | 'all' | 'english'>('all')
  const [topic, select] = useState(''),
    [term, query] = useState('')
  const labels = Object.fromEntries(topics.map((t) => [t.id, t.label]))
  const u = r.usage
  const rows = r.rows.filter(
    (w) =>
      (!topic || w.tasks.includes(topic)) &&
      (kind === 'all' || (kind === 'english' ? w.lang === '英文' : w.status === kind)) &&
      [w.title, w.author, w.site, ...w.tags].join(' ').toLowerCase().includes(term.trim().toLowerCase()),
  )
  const count = (s: string) =>
    r.rows.filter((w) => (s === 'english' ? w.lang === '英文' : w.status === s)).length
  return (
    <>
      <div className="dsInfo panel">
        <div className="split">
          <h2>
            <FileSearch />
            检索结果
          </h2>
          <small>{new Date(r.finished).toLocaleString('zh-CN', { hour12: false })}</small>
        </div>
        <div className="dsStats">
          {(
            [
              ['all', '全部条目', r.rows.length],
              ['ready', '建议收录', count('ready')],
              ['review', '待审核', count('review')],
              ['known', '库中已有', count('known')],
              ['english', '英文补缺', count('english')],
            ] as const
          ).map(([k, v, n]) => (
            <button key={k} aria-pressed={kind === k} className={'ds-' + k} onClick={() => filter(k)}>
              <span>{v}</span>
              <b>{n}</b>
            </button>
          ))}
        </div>
        <details>
          <summary>
            {r.tasks.length} 个方向　·　核实原页 {r.checked} 篇　·　排除 {r.excluded} 次　·　合并重复{' '}
            {r.merged} 次　·　{r.model ? '模型 ' + r.model : '本地分类'}　·　查看用量
          </summary>
          <p>
            公开网页请求 {u.pages} 次。模型调用 {u.models} 次，已报告输入 {u.prompt}、输出 {u.completion}{' '}
            tokens{u.unknown ? '，另有 ' + u.unknown + ' 次用量未知' : ''}。
            {r.engine === 'DeepSeek' ? (
              <>
                DeepSeek 补搜共 {u.search} 次，成功 {u.search - u.unknownSearch} 次。
              </>
            ) : u.search > 0 ? (
              <>
                Tavily 补搜 {u.search} 次，已报告 {u.credits} credits
                {u.unknownSearch ? '，另有 ' + u.unknownSearch + ' 次用量未知' : ''}。
              </>
            ) : null}
            实际费用以服务商账单为准。
          </p>
          <div className="dsMatrix">
            {r.tasks.map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  select(t.id)
                  filter('all')
                  query('')
                }}
              >
                <span>
                  {labels[t.id]}
                  <small>
                    {t.state} · 新候选 {t.new} · 英文 {t.foreign}
                  </small>
                </span>
                <b>{t.total}</b>
              </button>
            ))}
          </div>
        </details>
        {r.errors.length > 0 && (
          <details className="dsIssue">
            <summary>
              <TriangleAlert size={14} /> {r.errors.length} 次未能核实，展开查看原因
            </summary>
            {r.errors.map((e, i) => (
              <small key={i}>
                {e.site} · {e.task} · {e.reason}
              </small>
            ))}
          </details>
        )}
      </div>
      <div className="dsTools">
        <label>
          <Search size={16} />
          <input
            aria-label="搜索预览"
            value={term}
            placeholder="标题、作者、标签、来源"
            onChange={(e) => query(e.target.value)}
          />
          {term && (
            <button aria-label="清空搜索" onClick={() => query('')}>
              <X size={15} />
            </button>
          )}
        </label>
        <select aria-label="预览方向" value={topic} onChange={(e) => select(e.target.value)}>
          <option value="">全部方向</option>
          {r.tasks.map((t) => (
            <option key={t.id} value={t.id}>
              {labels[t.id]}
            </option>
          ))}
        </select>
        <small>{rows.length} 条</small>
      </div>
      <div className="dsRows panel">
        {!rows.length && <p>没有符合当前条件的条目。可以调整筛选或查看来源核验结果。</p>}
        {rows.map((w) => (
          <details key={w.id} className="dsWork">
            <summary>
              <div className={'dsType ds-' + w.status}>
                {w.medium === '视频' ? <Video size={20} /> : <BookOpen size={20} />}
              </div>
              <div className="dsText">
                <strong>{w.title}</strong>
                <small>
                  {w.site}　{w.author || '作者未核实'}　·　{w.published}　·　{w.category}
                </small>
              </div>
              <span className={'dsState ds-' + w.status}>
                {w.status === 'known' ? (
                  <Copy size={14} />
                ) : w.status === 'ready' ? (
                  <CircleCheck size={14} />
                ) : (
                  <CircleHelp size={14} />
                )}
                {statuses[w.status]}
              </span>
              <ChevronRight size={15} />
            </summary>
            <div className="dsBody">
              <div className="split">
                <span>{w.tasks.map((t) => labels[t]).join(' / ')}</span>
                <LinkBtn url={w.url}>打开原作</LinkBtn>
              </div>
              <p>
                {w.reasons.join(' · ') ||
                  '原链、署名、日期和主题均有依据。仅作收录建议，尚未核实当前版本适用性。'}
              </p>
              <CollectWork w={w} />
              {w.lang === '英文' && <small>中文检索未直接解决该需求，已补搜英文原作。</small>}
              {w.tags.length > 0 && (
                <div className="dsTags">
                  {w.tags.map((tag) => (
                    <span key={tag}>
                      {tag} {w.evidence[tag] && <small>{w.evidence[tag].join(' · ')}</small>}
                    </span>
                  ))}
                </div>
              )}
              {w.ai && (
                <p>
                  模型复核 · {w.ai.verdict}　「{w.ai.quote}」　{w.ai.tags.join(' / ')}
                </p>
              )}
            </div>
          </details>
        ))}
      </div>
    </>
  )
}

export function Discovery({ lookup = '' }: { lookup?: string }) {
  const [state, set] = useState<State>(),
    [tab, page] = useState(lookup ? 0 : 3)
  const [topics, choose] = useState<string[]>([]),
    [english, en] = useState(true)
  const [ai, setAi] = useState(false),
    [engine, setEngine] = useState(''),
    [cap, limit] = useState(5)
  const [pending, wait] = useState(false),
    [error, fail] = useState('')
  const alive = useRef(true),
    timer = useRef(0)
  async function call(action: string, payload: object = {}) {
    if (action !== 'state') wait(true)
    try {
      const s: State = await rpc('discovery', { action, ...payload })
      if (!alive.current) return false
      if (!s || s.error) {
        fail(s?.error || '需要使用新版 Windows 桌面端')
        return false
      }
      fail('')
      set(s)
      if (!s.settings.hasKey) setAi(false)
      if (action === 'save' || action === 'clear' || action === 'verify') {
        setEngine('')
        setAi(false)
      }
      clearTimeout(timer.current)
      if (s.busy) timer.current = window.setTimeout(() => void call('state'), 700)

      if (!state && action === 'state') {
        choose(
          lookup && book[lookup]
            ? ['path-' + lookup]
            : s.tasks.filter((t) => ['vog', 'doctrine', 'throne'].includes(t.id)).map((t) => t.id),
        )
        if (!lookup && s.busy) page(0)
      }
      return true
    } catch {
      fail('未能连接本机攻略服务')
      return false
    } finally {
      if (alive.current && action !== 'state') wait(false)
    }
  }
  useEffect(() => {
    alive.current = true
    void call('state')
    return () => {
      alive.current = false
      clearTimeout(timer.current)
    }
  }, [])
  const picked = topics.find((t) => t.startsWith('path-'))
  const p = state?.progress
  const cfg = state?.settings
  const running = !!state?.busy
  const active = useRef(false)
  useEffect(() => {
    if (active.current && !running && state?.report && !state.failure) page(1)
    active.current = running
  }, [running, state])
  return (
    <div className="ds">
      <Title
        page="discovery"
        description="每周核对公开原作与任务步骤。证据充分的进入攻略库，存疑的保留待审。"
      >
        <span className="dsTrust">
          <ShieldCheck size={16} />
          本机审核
        </span>
      </Title>
      {error && (
        <p className="warn">
          {error}{' '}
          <button className="link" onClick={() => void call('state')}>
            重试
          </button>
        </p>
      )}
      {state?.failure && <p className="warn">{state.failure}</p>}
      {state && cfg && (
        <>
          <div className="dsTabs">
            {[3, 0, 1, 2].map((i) => {
              const s = tabs[i]
              const Icon = icons[i]
              return (
                <button
                  key={s}
                  disabled={pending || running || (i === 1 && !state.report)}
                  aria-pressed={tab === i}
                  onClick={() => {
                    fail('')
                    page(i)
                  }}
                >
                  <Icon size={16} />
                  {s}
                </button>
              )
            })}
          </div>
          {running ? (
            <div className="dsRun panel">
              <h2>
                <LoaderCircle className="dsSpin" />
                正在检索真实原作
              </h2>
              <p>{p?.label || '准备检索'}</p>
              <progress value={p?.done || 0} max={p?.total || 1} />
              <div className="split">
                <small>
                  方向 {p?.done || 0} / {p?.total || topics.length}　·　网页请求 {p?.pages || 0}　·　已整理{' '}
                  {p?.found || 0}　·　模型调用 {p?.models || 0}
                </small>
                <button className="btn" disabled={pending} onClick={() => void call('cancel')}>
                  <Square size={13} />
                  停止检索
                </button>
              </div>
              <small>可以切换到其他页面。停止后保留上次完成的报告，已经发出的请求可能产生费用。</small>
            </div>
          ) : tab === 3 ? (
            <Weekly />
          ) : tab === 2 ? (
            <Services cfg={cfg} save={call} busy={pending} />
          ) : tab === 1 && state.report ? (
            <Results topics={[...state.tasks, ...activityOptions]} report={state.report} />
          ) : (
            <>
              <div className="dsPlan panel">
                <div className="split">
                  <h2>
                    <Globe2 />
                    检索方向
                  </h2>
                  <div className="dsQuick">
                    <button onClick={() => choose(['vog', 'doctrine', 'throne'])}>首轮 3 项</button>
                    <button onClick={() => choose(state.tasks.map((t) => t.id))}>全选</button>
                    <button onClick={() => choose([])}>清空</button>
                  </div>
                </div>
                <p>
                  先查哔哩哔哩、电玩帮和游民星空。每个方向最多核验 3 条中文新候选，按作品编号与内置库去重。
                </p>
                <div className="path-scope">
                  <label>
                    指定活动或解谜专题
                    <select
                      value={picked || ''}
                      aria-label="按副本检索"
                      onChange={(e) => choose(e.target.value ? [e.target.value] : [])}
                    >
                      <option value="">使用下方通用方向</option>
                      {categories.map((c) => (
                        <optgroup key={c} label={c}>
                          {activityOptions
                            .filter((t) => book[t.id.slice(5)].category === c)
                            .map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.label}
                              </option>
                            ))}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                  {picked && <small>只查所选专题。结果需要你核对后再收录。</small>}
                </div>
                {!picked && (
                  <div className="dsGrid">
                    {state.tasks.map((t) => (
                      <label key={t.id} title={'命运2 ' + t.query}>
                        <input
                          type="checkbox"
                          checked={topics.includes(t.id)}
                          onChange={(e) =>
                            choose(e.target.checked ? [...topics, t.id] : topics.filter((x) => x !== t.id))
                          }
                        />
                        {t.label}
                      </label>
                    ))}
                  </div>
                )}
                <div className="dsChecks">
                  <label>
                    <input type="checkbox" checked={english} onChange={(e) => en(e.target.checked)} />
                    英文补缺 <small>Blueberries.gg · 每方向最多 1 条</small>
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      disabled={!cfg.hasKey}
                      checked={ai}
                      onChange={(e) => setAi(e.target.checked)}
                    />
                    模型复核 <small>{cfg.model || '未配置'}</small>
                  </label>
                  {cfg.deepseek || cfg.hasSearch ? (
                    <label>
                      网页补搜
                      <select
                        aria-label="网页补搜"
                        value={engine}
                        onChange={(e) => setEngine(e.target.value)}
                      >
                        <option value="">关闭</option>
                        {cfg.deepseek && <option value="DeepSeek">DeepSeek</option>}
                        {cfg.hasSearch && <option value="Tavily">Tavily</option>}
                      </select>
                    </label>
                  ) : (
                    <button className="link" onClick={() => page(2)}>
                      配置 DeepSeek <ChevronRight size={14} />
                    </button>
                  )}
                </div>
                {(ai || !!engine) && (
                  <div className="dsLimit">
                    <span>本轮可能产生费用</span>
                    {ai && (
                      <label>
                        模型上限
                        <select value={cap} onChange={(e) => limit(Number(e.target.value))}>
                          {[1, 5, 10, 20, 30].map((v) => (
                            <option key={v} value={v}>
                              {v} 次
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {engine && (
                      <span>
                        {engine} 搜索上限 {topics.length * (english ? 2 : 1)} 次
                      </span>
                    )}
                  </div>
                )}
                <div className="dsEnd">
                  <small>
                    已选 {topics.length} / {picked ? 1 : state.tasks.length}　·　
                    {!ai && !engine ? '仅使用公开网页和本地词表' : '按本轮选择调用服务'}
                  </small>
                  <button
                    className="primary"
                    disabled={pending || topics.length === 0}
                    onClick={() => void call('run', { topics, english, ai, engine, cap })}
                  >
                    <Play size={16} />
                    开始预览
                  </button>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}

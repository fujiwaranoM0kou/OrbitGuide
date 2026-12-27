import { useContext, useDeferredValue, useEffect, useMemo, useState } from 'react'
import {
  ScanText,
  BookOpenCheck,
  ChevronRight,
  Pin,
  RotateCcw,
  Radio,
  ArrowUpRight,
  NotebookText,
  Search,
  X,
  Check,
  BookmarkCheck,
  MapPin,
} from 'lucide-react'
import { Connection } from './Account'
import { useActivityScope } from './ActivityScope'
import { useApp, LinkBtn } from './ui'
import { hudLinks } from './HudSources'
import { book, card, label, stepId } from './routeIndex'
import { rpc } from './core'
import { LensMedia, type Reading } from './LensMedia'
import { searchTargets, describeMatch, indexedPaths, trials, lensTargets, type Hit } from './lensIndex'
import './lens.css'

const counts = indexedPaths.map((path) => {
  const rows = lensTargets.filter((t) => t.path === path.key)
  return {
    path,
    total: rows.length,
    unique: rows.filter((r) => r.status === 'unique').length,
    manual: rows.filter((r) => r.status === 'manual').length,
    ambiguous: rows.filter((r) => r.status === 'ambiguous').length,
    quest: rows.filter((r) => r.questHash).length,
  }
})

function Result({ row, confirm }: { row: Hit; confirm: () => void }) {
  return (
    <button className="lensHit" onClick={confirm}>
      <span>
        {row.path.name} · {label(row.step)}
      </span>
      <strong>{row.step.text}</strong>
      {!!row.step.objective && <small>{row.step.objective}</small>}
      <small>
        {row.reason}
        {row.step.text !== row.matched ? ' · ' + row.matched : ''}
      </small>
      <ChevronRight size={16} />
    </button>
  )
}
function Chosen({ name, i, reset }: { name: string; i: number; reset: () => void }) {
  const { guides, open, toast, data } = useApp()
  const path = book[name],
    step = path.steps[i],
    id = stepId(path, step)
  const links = hudLinks(path, step, guides)
  const evidence = lensTargets.find((t) => t.path === name && t.step === step.id)
  const proof =
    evidence?.aliases.filter(
      (a, i, rows) =>
        (a.lang === 'zh-chs' || a.location === 'chapter') &&
        ![step.text, step.objective].includes(a.text) &&
        rows.findIndex((v) => v.text === a.text) === i,
    ) || []
  return (
    <div className="lensChosen">
      <div className="lensLine">
        <small>
          <Check size={14} /> 手动确认
        </small>
        <button className="link" onClick={reset}>
          <RotateCcw size={13} /> 撤销选择
        </button>
      </div>
      <h3>
        {path.name} · {label(step)}
      </h3>
      <p>{step.text}</p>
      {step.objective && <p>{step.objective}</p>}
      {data.cues[id] && <p>个人提示 · {data.cues[id]}</p>}
      <div className="lensActions">
        <button className="primary" onClick={() => open({ ...card[name], jump: i })}>
          <BookOpenCheck size={15} /> 打开这一步
        </button>
        {!!window.pywebview && (
          <button
            className="btn"
            onClick={async () => {
              const err = await rpc('panels', { op: 'pin', pin: { key: name, step: i } })
              toast(err || '已固定到战斗浮窗 · ' + data.keys.hudEdit + ' 可恢复跟随')
            }}
          >
            <Pin size={15} /> 固定浮窗
          </button>
        )}
      </div>
      {links.slice(0, 4).map((l) => (
        <div className="lensRef" key={l.url}>
          <span>{l.caption}</span>
          <LinkBtn url={l.url}>
            {l.title}
            <ArrowUpRight size={14} />
          </LinkBtn>
        </div>
      ))}
      {!links.length && <p>这一步还没有已核对的原作定位。</p>}
      <details className="lensProof">
        <summary>核对依据</summary>
        <p>
          {evidence?.questHash
            ? '任务物品编号 ' +
              evidence.questHash +
              ' · ' +
              (evidence.status === 'unique' ? '同路线任务文案无重复' : '文案重复，请对照任务目标')
            : '章节名与成就记录只作参考，不代表本次活动进度。'}
        </p>
        {proof.slice(0, 6).map((a, n) => (
          <div className="lensRef" key={n}>
            <span>
              {a.kind === 'quest'
                ? '任务描述'
                : a.kind === 'objective'
                  ? '目标记录'
                  : a.location === 'chapter'
                    ? '原作章节'
                    : '成就记录'}
            </span>
            <b>{a.text}</b>
          </div>
        ))}
      </details>
      <small>仅供查阅，确认不会标为完成。</small>
    </div>
  )
}
export function Lens({ owner, hidden }: { owner: string; hidden: boolean }) {
  const { data, open } = useApp()
  const { state } = useContext(Connection)
  const { location } = useActivityScope(state, data.localSearch)
  const [raw, edit] = useState(''),
    text = useDeferredValue(raw)
  const [frames, setFrames] = useState<Reading[]>([]),
    [frame, setIndex] = useState(0)
  const [scope, choose] = useState(''),
    [selected, pick] = useState<{ name: string; i: number }>()
  const [dismissed, hide] = useState(false),
    [more, expand] = useState(false),
    [show, stats] = useState(false)
  const [browse, chapter] = useState('')
  const hits = useMemo(() => searchTargets(text, scope), [text, scope])
  const route = book[scope]
  const [moment, seekFrame] = useState<{ at: number }>()
  const [busy, scanning] = useState(false)
  const current = frames[frame]
  const lines =
    current?.text
      .split(/\n/)
      .map((x) => x.trim())
      .filter(Boolean) || []
  const changed = raw !== text
  function update(s: string) {
    edit(s)
    pick(undefined)
    hide(false)
    expand(false)
    chapter('')
  }
  function filter(key: string) {
    choose(key)
    pick(undefined)
    hide(false)
    expand(false)
    chapter('')
  }
  function review(rs: Reading[]) {
    setFrames(rs)
    const n = Math.max(0, rs.length - 1)
    setIndex(n)
    update(rs[n]?.text || '')
  }
  const preview = useMemo(() => frames.map((r) => searchTargets(r.text, scope)[0]), [frames, scope])
  const rejected = () => {
    pick(undefined)
    hide(true)
    chapter('')
  }
  const [age, clock] = useState(Date.now())
  useEffect(() => {
    if (!location) return
    const tick = window.setInterval(() => clock(Date.now()), 5000)
    return () => clearInterval(tick)
  }, [location?.key])
  return (
    <div className="lens">
      <div className="lensHead">
        <div>
          <h1>目标识别</h1>
          <p>从已有截图或录像查找攻略，也可以直接输入任务文字。</p>
        </div>
        <button className="btn" aria-expanded={show} onClick={() => stats(!show)}>
          <NotebookText size={16} /> 支持范围
        </button>
      </div>
      {show && (
        <section className="lensCoverage">
          <div className="lensLine">
            <h2>
              已收录 {indexedPaths.length} 条路线 · {lensTargets.length} 步
            </h2>
            <button className="icon" aria-label="关闭范围" onClick={() => stats(false)}>
              <X size={17} />
            </button>
          </div>
          <p>
            按静态任务文案去重。编号用于关联 Bungie
            进度。多人活动的章节和成就名称仅供手选，不能据此判断游戏进度。
          </p>
          <div className="lensTable">
            <table>
              <thead>
                <tr>
                  <th>活动</th>
                  <th>步骤</th>
                  <th>有任务编号</th>
                  <th>文案唯一</th>
                  <th>重复待核</th>
                  <th>手选</th>
                </tr>
              </thead>
              <tbody>
                {counts.map((c) => (
                  <tr key={c.path.key}>
                    <td>
                      <button
                        className="link"
                        onClick={() => {
                          filter(c.path.key)
                          stats(false)
                        }}
                      >
                        {c.path.name}
                      </button>
                    </td>
                    <td>{c.total}</td>
                    <td>{c.quest}</td>
                    <td>{c.unique}</td>
                    <td>{c.ambiguous}</td>
                    <td>{c.manual}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {location && (
        <section className="lensLive">
          <Radio size={19} />
          <div>
            <b>当前活动 · {location.path.name}</b>
            <small>
              {location.origin} ·{' '}
              {Math.max(
                0,
                Math.floor(
                  (age - Date.parse(state.activity?.mintedAt || state.activityUpdated || '')) / 1000,
                ),
              )}{' '}
              秒前 · {location.jump != null ? label(location.path.steps[location.jump]) : '手动选章节'}
            </small>
          </div>
          {indexedPaths.includes(location.path) && (
            <button className="btn" onClick={() => filter(location.path.key)}>
              限定本关
            </button>
          )}
          <button className="link" onClick={() => open(location.item)}>
            查看活动
            <ChevronRight size={15} />
          </button>
        </section>
      )}
      <div className="lensGrid">
        <div className="lensLeft">
          <LensMedia onBusy={scanning} owner={owner} hidden={hidden} reading={review} moment={moment} />
          {frames.length > 1 && !busy && (
            <section className="lensFrames">
              <h2>
                <BookmarkCheck size={16} /> 录像取帧
              </h2>
              {frames.map((f, i) => (
                <button
                  key={i}
                  aria-pressed={i === frame}
                  onClick={() => {
                    if (f.at != null) seekFrame({ at: f.at })
                    setIndex(i)
                    update(f.text)
                  }}
                >
                  <b>{f.at?.toFixed(1)} s</b>
                  <span>
                    {preview[i]
                      ? preview[i].path.name + ' · ' + label(preview[i].step) + ' 候选'
                      : f.text
                        ? '未匹配到章节'
                        : '无文字'}
                  </span>
                  <small>{f.ms} ms</small>
                </button>
              ))}
            </section>
          )}
          <section className="lensTrials">
            <h2>
              <MapPin size={16} /> 常用路线
            </h2>
            <div>
              {trials.map((k) => (
                <button key={k} aria-pressed={scope === k} onClick={() => filter(scope === k ? '' : k)}>
                  {book[k].name}
                </button>
              ))}
            </div>
            <p>截图和录像仅用于查找资料。识别结果与当前活动相互独立，不会自动切换游戏小窗。</p>
          </section>
        </div>
        <section className="lensFind">
          <div className="lensLine">
            <h2>
              <Search size={17} /> 查找攻略步骤
            </h2>
            {current && (
              <small>
                {current.lang || '无文字'} · {current.ms} ms
              </small>
            )}
          </div>
          <label htmlFor="lensScope">检索范围</label>
          <select id="lensScope" value={scope} onChange={(e) => filter(e.target.value)}>
            <option value="">全部已收录路线</option>
            {['主线', '突袭', '地牢'].map((c) => (
              <optgroup key={c} label={c}>
                {indexedPaths
                  .filter((p) => p.category === c)
                  .map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.name}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
          <div className="lensLine">
            <label htmlFor="lensText">任务文字</label>
            {raw && !busy && (
              <button className="link" onClick={() => update('')}>
                清空
              </button>
            )}
          </div>
          <textarea
            readOnly={busy}
            id="lensText"
            value={raw}
            onChange={(e) => update(e.target.value)}
            maxLength={1800}
            placeholder="输入任务原文，或在识别后修正错字"
            spellCheck={false}
          />
          {lines.length > 1 && !busy && (
            <div className="lensLines">
              <select
                aria-label="从识别结果选择一行"
                value=""
                onChange={(e) => {
                  if (e.target.value) update(e.target.value === 'all' ? current.text : lines[+e.target.value])
                }}
              >
                <option value="">选一行重新查找 · 共 {lines.length} 行</option>
                <option value="all">恢复全部识别文字</option>
                {lines.map((x, i) => (
                  <option key={i} value={i}>
                    {i + 1} · {x.slice(0, 55)}
                  </option>
                ))}
              </select>
              {raw.split('\n').length > 24 && <small>整段检索取前 24 行，可单选后面的目标。</small>}
            </div>
          )}
          {busy ? (
            <div role="status" className="lensReady">
              识别中 · 完成后可编辑文字
            </div>
          ) : selected ? (
            <Chosen {...selected} reset={() => pick(undefined)} />
          ) : !text.trim() && !scope ? (
            <div className="lensReady">
              <ScanText size={27} />
              <strong>等待任务文字</strong>
              <span>支持中英文。指定活动可以缩小范围。</span>
            </div>
          ) : (
            <div className="lensMatches" aria-live="polite">
              {!dismissed && text.trim() && (
                <>
                  <div className="lensLine">
                    <b>{changed ? '匹配中…' : describeMatch(hits)}</b>
                    {hits.length > 0 && (
                      <button className="link" onClick={rejected}>
                        都不对
                      </button>
                    )}
                  </div>
                  {!changed &&
                    hits
                      .slice(0, more ? 12 : 2)
                      .map((h) => (
                        <Result
                          key={stepId(h.path, h.step)}
                          row={h}
                          confirm={() => pick({ name: h.path.key, i: h.index })}
                        />
                      ))}
                  {hits.length > 2 && !more && (
                    <button className="link" onClick={() => expand(true)}>
                      查看其他候选（{Math.min(12, hits.length) - 2}）
                    </button>
                  )}
                </>
              )}
              {(!hits.length || dismissed || route) && (
                <>
                  <p>
                    {dismissed ? '已忽略本次候选。' : ''}
                    {route
                      ? '可按目录手动选择准确步骤。'
                      : '请更正文字，或先选择上方的检索范围，再从目录选择。'}
                  </p>
                  {route && (
                    <select
                      aria-label="手选步骤"
                      value={browse}
                      onChange={(e) => {
                        const value = e.target.value
                        chapter('')
                        if (value !== '') pick({ name: scope, i: +value })
                      }}
                    >
                      <option value="">选择{route.name}的步骤</option>
                      {route.steps.map((s, i) => (
                        <option key={s.id} value={i}>
                          {label(s)} · {s.text.slice(0, 40)}
                        </option>
                      ))}
                    </select>
                  )}
                </>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}

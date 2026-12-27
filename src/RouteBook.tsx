import { EncounterLoot } from './FieldGuide'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Circle,
  Film,
  Layers3,
  List,
  MonitorPlay,
  PanelTopOpen,
  Pin,
  Play,
  Puzzle,
  Route,
  Search,
  X,
} from 'lucide-react'
import { type Item, publishedOrder, rpc, videoEmbed } from './core'
import { useApp, Favorite, Title, LinkBtn, Empty } from './ui'
import {
  type Path,
  type Objective,
  paths,
  book,
  card,
  pathsAsItems,
  categories,
  artUrl,
  chapters,
  label,
  parentName,
  position,
  references,
  resultsFor,
  stepId,
} from './routeIndex'

function Art({ p }: { p: Path }) {
  return p.art ? (
    <img
      className="path-art"
      loading="lazy"
      alt=""
      src={artUrl(p)}
      onError={(e) => (e.currentTarget.hidden = true)}
    />
  ) : null
}
export function QuickPaths() {
  const { data, open, nav } = useApp()
  const last = data.recent.find((k) => k.startsWith('path-') && book[k.slice(5)]?.steps.length)
  const p = last && book[last.slice(5)]
  return (
    <div className="path-shortcuts">
      {p && (
        <button className="path-resume" onClick={() => open(card[p.key])}>
          <Art p={p} />
          <span>
            <small>继续查看 · {label(p.steps[position(p, data)])}</small>
            <strong>{p.name}</strong>
          </span>
          <ArrowRight size={17} />
        </button>
      )}
      <div className="path-links">
        <button className="btn" onClick={() => nav('routes')}>
          <Route size={15} />
          副本导航
        </button>
        <button className="btn" onClick={() => nav('puzzles')}>
          <Puzzle size={15} />
          解谜攻略
        </button>
      </div>
    </div>
  )
}
export function RouteBook() {
  const { data, mini, open, page, nav, guides } = useApp()
  const [cat, choose] = useState(page === 'puzzles' ? '解谜' : '主线')
  const [q, query] = useState('')
  const [scope, filter] = useState('全部')
  const match = q.trim()
    ? resultsFor(q, pathsAsItems, data.favs, 120)
    : pathsAsItems.filter((t) => t.category === cat)
  const hits = match.filter((t) => {
    const p = book[t.route!]
    return (
      scope === '全部' ||
      (scope === '已有攻略'
        ? references(p, guides).length > 0 || p.steps.some((s) => s.section)
        : scope === '有进度'
          ? p.steps.some((s) => data.checks.includes(stepId(p, s))) || data.progress[card[p.key].id] != null
          : !!p.old)
    )
  })
  return (
    <div className="path-book">
      {mini ? (
        <div className="path-top">
          <button className="icon" title="返回速查" onClick={() => nav('home')}>
            <ArrowLeft size={17} />
          </button>
          <strong>{cat === '解谜' ? '解谜攻略' : '副本导航'}</strong>
        </div>
      ) : (
        <Title
          page={cat === '解谜' ? '解谜攻略' : '副本导航'}
          description="从活动进入具体步骤。勾选记录保存在本机，历史内容可能已不可游玩。"
        />
      )}
      <div className="path-controls">
        <div className="input">
          <Search size={17} />
          <input value={q} placeholder="搜索全目录、步骤、别名…" onChange={(e) => query(e.target.value)} />
          {q && (
            <button title="清空" onClick={() => query('')}>
              <X size={15} />
            </button>
          )}
        </div>
        <select aria-label="目录筛选" value={scope} onChange={(e) => filter(e.target.value)}>
          {['全部', '已有攻略', '有进度', '历史内容'].map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
      </div>
      <div className="chips">
        {categories.map((c) => (
          <button
            className={c === cat && !q ? 'active' : ''}
            key={c}
            onClick={() => {
              query('')
              choose(c)
              filter('全部')
            }}
          >
            {c}
            {!mini && ' ' + paths.filter((p) => p.category === c).length}
          </button>
        ))}
      </div>
      <div className="path-grid">
        {hits.map((t) => {
          const p = book[t.route!],
            refs = references(p, guides)
          const done = p.steps.filter((s) => data.checks.includes(stepId(p, s))).length
          const progress = data.progress[card[p.key].id] != null
          const sub = p.parent ? parentName(p) : p.old ? '历史内容' : p.category
          return (
            <button className="path-card" key={t.id} onClick={() => open(t)}>
              <Art p={p} />
              <span className="path-badge">
                {p.category === '解谜' ? <Puzzle size={14} /> : <Layers3 size={14} />}
                {sub}
              </span>
              <strong>{t.title}</strong>
              <small>
                {t.jump != null
                  ? '定位步骤'
                  : p.steps.length
                    ? (done ? done + ' / ' : '') +
                      p.steps.length +
                      (p.steps[0].group === '遭遇战' ? ' 场遭遇战' : ' 步') +
                      '　'
                    : ''}
                {t.jump == null &&
                  (refs.length
                    ? refs.length + ' 篇原作'
                    : p.steps.some((s) => s.section)
                      ? '分步原作'
                      : p.reference
                        ? '英文参考'
                        : '仅官方资料')}
              </small>
              {(progress || done > 0) && t.jump == null && (
                <span className="path-pin">{done === p.steps.length ? '已勾完' : '继续'}</span>
              )}
              {done > 0 && (
                <span className="path-fill" style={{ width: (done / p.steps.length) * 100 + '%' }} />
              )}
            </button>
          )
        })}
      </div>
      {!hits.length && <Empty>没有符合条件的条目。</Empty>}
    </div>
  )
}

function Contents({ p, step, go }: { p: Path; step: number; go: (n: number) => void }) {
  const { data } = useApp()
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const host = list.current,
      selected = host?.querySelector<HTMLElement>('[aria-current=step]')
    if (host && selected)
      host.scrollTop = selected.offsetTop - host.clientHeight / 2 + selected.clientHeight / 2
  }, [step])
  return (
    <div className="path-list" ref={list}>
      {p.steps.map((s, i) => (
        <button key={s.id} aria-current={step === i ? 'step' : undefined} onClick={() => go(i)}>
          {data.checks.includes(stepId(p, s)) ? <CheckCircle2 size={15} /> : <Circle size={14} />}
          <span>
            <small>
              {label(s)} {s.clip ? ' · P' + s.clip[1] : s.section ? ' · 原作' : ''}
            </small>
            <b>{s.objective || s.mission || s.text.split(/[。\n]/)[0] || s.text}</b>
          </span>
        </button>
      ))}
    </div>
  )
}
function videoUrl(id: string, page: number) {
  return 'https://www.bilibili.com/video/' + id.slice(3) + '/?p=' + page
}
function Works({ p, s, play }: { p: Path; s?: Objective; play: (url: string) => void }) {
  const { guides, open, data, mini, nav } = useApp()
  const [type, filter] = useState('全部')
  const items = references(p, guides).sort(publishedOrder)
  const parts = (g: Item) => chapters[g.id]
  const visible = items.filter(
    (g) => type === '全部' || (type === '视频' ? g.video || g.videos?.length : !g.video && !g.videos?.length),
  )
  const query = ['命运2', parentName(p), p.name, s?.mission || '', p.category === '解谜' ? '解密' : '攻略']
    .filter(Boolean)
    .join(' ')
  return (
    <div className="path-works">
      <div className="path-top">
        <h3>
          {s ? '相关原作' : '攻略原作'} · {items.length}
        </h3>
        {items.length > 1 && (
          <select aria-label="攻略形式" value={type} onChange={(e) => filter(e.target.value)}>
            {['全部', '视频', '图文'].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        )}
      </div>
      {visible.map((g) => (
        <div className="path-work" key={g.id}>
          <button className="path-work-link" onClick={() => open(g)}>
            {g.video ? <Film size={17} /> : <BookOpen size={17} />}
            <span>
              <strong>{g.title}</strong>
              <small>
                {[g.author || g.sourceName, g.published, data.tiers[g.id] && 'Tier ' + data.tiers[g.id]]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </span>
            <ChevronRight size={15} />
          </button>
          {parts(g) && (
            <details>
              <summary>{parts(g).length} 个视频分段</summary>
              <div>
                {parts(g).map((t, i) => (
                  <button key={i} onClick={() => play(videoUrl(g.id, i + 1))}>
                    P{i + 1}　{t}
                  </button>
                ))}
              </div>
            </details>
          )}
        </div>
      ))}
      {!visible.length && (
        <p>
          {items.length
            ? '没有这种形式的攻略。'
            : p.steps.some((s) => s.section)
              ? '请在上方任务目标中查看分步原作。'
              : '还没有核验过的对应原作。'}
        </p>
      )}
      <div className="path-lookup">
        {!mini && !!window.pywebview && (
          <button className="btn" onClick={() => nav('discover-' + p.key)}>
            <Search size={15} />
            检索本页新攻略
          </button>
        )}
        {p.reference && (
          <LinkBtn url={p.reference.url + '#' + p.reference.section}>
            Destinypedia · 英文
            {
              (
                { Walkthrough: '流程', Objectives: '目标', Enemies: '敌人', Overview: '概述' } as Record<
                  string,
                  string
                >
              )[p.reference.section]
            }
          </LinkBtn>
        )}
        <LinkBtn url={'https://search.bilibili.com/all?keyword=' + encodeURIComponent(query)}>
          在 B 站搜索相关攻略
        </LinkBtn>
      </div>
    </div>
  )
}
function StepCue({ id, focus }: { id: string; focus: boolean }) {
  const { data, save } = useApp()
  const content = data.cues[id] || ''
  const [draft, write] = useState<string>()
  if (focus) return content ? <p className="path-note">我的提示　{content}</p> : null
  return draft == null ? (
    <button className="path-note-add" onClick={() => write(content)}>
      {content ? '我的提示　' + content : '＋ 写本步提示'}
    </button>
  ) : (
    <div className="path-note-edit">
      <textarea
        aria-label="本步提示"
        autoFocus
        maxLength={160}
        value={draft}
        onChange={(e) => write(e.target.value)}
        placeholder="记下自己的站位或分工，保存在本机"
      />
      <div className="path-top">
        <button onClick={() => write(undefined)}>取消</button>
        <button
          className="btn"
          onClick={() => {
            const cues = { ...data.cues }
            if (draft.trim()) cues[id] = draft.trim()
            else delete cues[id]
            void save('cues', cues)
            write(undefined)
          }}
        >
          {draft.trim() ? '保存提示' : '清除提示'}
        </button>
      </div>
    </div>
  )
}
export function RouteReader({
  t,
  live,
  pauseFollow,
}: {
  t: Item
  live?: { key: string; jump?: number; origin?:string; conflict?:boolean }
  pauseFollow?: () => void
}) {
  const { open, back, overlay, step, setStep, mini, data, save, guides, toast } = useApp()
  const p = book[t.route!],
    steps = p.steps
  const i = Math.max(0, Math.min(steps.length - 1, step)),
    s = steps[i]
  const [showList, toggle] = useState(false),
    [focus, shrink] = useState(false),
    [video, setVideo] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const checked = s && data.checks.includes(stepId(p, s))
  const complete = steps.filter((r) => data.checks.includes(stepId(p, r))).length
  const related = paths.filter((x) => x.parent === p.key)
  const shared =
    s?.mission &&
    !s.objective &&
    !s.clip &&
    steps.find((other) => other.clip && other.mission === s.mission && other.text === s.text)
  const clip = s?.clip || (shared ? shared.clip : undefined)
  const sharedChapter = clip && (shared || steps.some((other) =>
    other.id !== s?.id && other.clip?.[0] === clip[0] && other.clip[1] === clip[1],
  ))
  const section = s?.section
  const origin = s?.origin
  const time =
    section?.url.match(/^https:\/\/www\.bilibili\.com\/video\/BV[A-Za-z0-9]{10}\/?\?t=(\d{1,6})$/)?.[1] ??
    section?.url.match(/^https:\/\/www\.youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}&t=(\d{1,6})s$/)?.[1]
  const sources = references(p, guides)
  const points = s
    ? sources.flatMap((g) => {
        const link = g.pointers?.[stepId(p, s)]
        return link ? [{ g, link }] : []
      })
    : []
  const hide = () => setVideo('')
  function play(url: string) {
    pauseFollow?.()
    toggle(false)
    setVideo(url)
    requestAnimationFrame(() =>
      root.current?.querySelector('.path-player')?.scrollIntoView({ block: 'nearest' }),
    )
  }
  function go(n: number) {
    toggle(false)
    hide()
    setStep(n)
  }
  useLayoutEffect(() => {
    hide()
    toggle(false)
    root.current?.closest('main')?.scrollTo(0, 0)
  }, [i])
  useLayoutEffect(() => {
    if (
      live &&
      live.jump == null &&
      mini &&
      steps.length > 1 &&
      (p.category === '主线' || data.progress[t.id] == null)
    ) {
      shrink(false)
      toggle(true)
    }
  }, [live?.key])
  useEffect(() => {
    window.addEventListener('orbitPause', hide)
    return () => window.removeEventListener('orbitPause', hide)
  }, [])
  useEffect(() => {
    if (!mini || !focus || !window.pywebview) return
    const reader = root.current!
    let target = 0
    const measure = () => {
      const host = reader.closest('main')!
      const desired = Math.max(
        300,
        Math.ceil(reader.offsetHeight + window.innerHeight - host.clientHeight + 27),
      )
      const px = Math.max(250, Math.round(desired * devicePixelRatio))
      if (target !== px) {
        target = px
        void rpc('hud', px)
      }
    }
    const observer = new ResizeObserver(measure)
    observer.observe(reader)
    measure()
    return () => {
      observer.disconnect()
      void rpc('hud', 0)
    }
  }, [mini, focus])
  function mark() {
    const id = stepId(p, s)
    void save('checks', checked ? data.checks.filter((k) => k !== id) : [...data.checks, id])
  }
  return (
    <div className={'path-reader ' + (focus ? 'path-focused' : '')} ref={root}>
      <div className="path-top">
        {!focus && (
          <button className="btn" title="返回" onClick={back}>
            <ArrowLeft size={16} />
            {!mini && '返回'}
          </button>
        )}
        {focus ? (
          <strong>{p.name}</strong>
        ) : (
          <span className="path-kicker">
            {p.category}
            {p.old ? ' · 历史内容' : ''}
          </span>
        )}
        <div className="grow" />
        {!focus && <Favorite item={t} />}
        {!focus && !!window.pywebview && (
          <button
            className="btn"
            title="固定到战斗浮窗"
            onClick={async () => {
              const err = await rpc('panels', { op: 'pin', pin: { key: p.key, step: i } })
              toast(err || '已固定 · ' + data.keys.hudEdit + ' 编辑位置')
            }}
          >
            <Pin size={15} />
            {!mini && '固定浮窗'}
          </button>
        )}
        {mini && s && (
          <button
            className="btn"
            title={focus ? '恢复完整小窗' : '只显示当前步骤'}
            onClick={() => {
              toggle(false)
              hide()
              shrink(!focus)
              root.current?.closest('main')?.scrollTo(0, 0)
            }}
          >
            {focus ? <ChevronsUpDown size={15} /> : <ChevronsDownUp size={15} />}
            {focus ? '展开' : '精简'}
          </button>
        )}
        {!focus &&
          (mini ? (
            window.pywebview && (
              <button className="icon" title="在主窗口查看" onClick={() => rpc('main', t.id)}>
                <PanelTopOpen size={17} />
              </button>
            )
          ) : (
            <button className="btn" onClick={() => overlay(t.id)}>
              <MonitorPlay size={16} />
              发送到小窗
            </button>
          ))}
      </div>
      {!focus && (
        <div className="path-banner">
          <Art p={p} />
          <div>
            {p.parent && (
              <button onClick={() => open(card[p.parent!])}>
                {parentName(p)}
                <ChevronRight size={15} />
              </button>
            )}
            <h1>{p.name}</h1>
            {s && (
              <small>
                手动进度　{complete} / {steps.length}　·　{p.old ? '历史内容' : '仅本机'}
              </small>
            )}
            {p.description && <p>{p.description}</p>}
          </div>
        </div>
      )}
      {!focus && <EncounterLoot routeKey={p.key} />}
      {!focus && !!related.length && (
        <div className="path-related">
          {related.map((c) => (
            <button className="btn" key={c.key} onClick={() => open(card[c.key])}>
              {c.category === '解谜' ? <Puzzle size={14} /> : <Route size={14} />}
              {c.name}
            </button>
          ))}
        </div>
      )}
      <div className={'path-layout ' + (!s ? 'solo' : '')}>
        {!mini && s && (
          <div className="path-toc">
            <h3>
              <List size={17} />
              步骤目录
            </h3>
            <Contents p={p} step={i} go={go} />
          </div>
        )}
        <div>
          {s && (
            <div className="path-objective">
              <div className="path-top">
                <span className="path-kicker">{showList && live ? '选择步骤' : label(s)}</span>
                <small>
                  {live
                    ? showList
                      ? '仅识别到活动'
                      : live.jump === i
                        ? live.origin || '任务名匹配'
                        : '阅读位置'
                    : s.group === '原作分段'
                      ? '作者目录'
                      : 'Bungie 目标'}
                </small>
                <div className="grow" />
                {mini && !focus && (
                  <button className="btn" onClick={() => toggle(!showList)}>
                    <List size={14} />
                    {showList ? '收起' : '目录'}
                  </button>
                )}
              </div>
              <div className="path-track" aria-label={'浏览位置 ' + (i + 1) + ' / ' + steps.length}>
                {steps.map((r, j) => (
                  <i
                    key={r.id}
                    className={i === j ? 'now' : data.checks.includes(stepId(p, r)) ? 'yes' : ''}
                  />
                ))}
              </div>
              {mini && showList ? (
                <Contents p={p} step={i} go={go} />
              ) : (
                <>
                  {s.mission && <h2>{s.mission}</h2>}
                  {s.objective && <strong>完成条件 · {s.objective}</strong>}
                  {(!focus || !data.cues[stepId(p, s)]) && <p>{s.text}</p>}
                  {!focus &&
                    s.targets?.map((r) => (
                      <small key={r.label}>
                        目标数量 · {r.label.replace(/^已/, '')} × {r.goal}
                      </small>
                    ))}
                  <StepCue key={s.id} id={stepId(p, s)} focus={focus} />
                  <div className="path-action">
                    <button className="btn" title="上一步" disabled={!i} onClick={() => go(i - 1)}>
                      <ChevronLeft size={16} />
                      {!mini && '上一步'}
                    </button>
                    <button
                      className={'btn ' + (checked ? 'is-checked' : '')}
                      onClick={mark}
                      aria-pressed={!!checked}
                    >
                      <Check size={16} />
                      {checked ? '已完成' : '标为完成'}
                    </button>
                    <button
                      className="primary"
                      title="下一步"
                      disabled={i === steps.length - 1}
                      onClick={() => go(i + 1)}
                    >
                      下一步
                      <ChevronRight size={16} />
                    </button>
                  </div>
                  {!focus &&
                    (clip ? (
                      <button className="path-play" onClick={() => play(videoUrl(...clip))}>
                        <Play size={15} />
                        {sharedChapter ? '作者分段（多步共用）' : '本步视频'} · P{clip[1]}　
                        {chapters[clip[0]][clip[1] - 1]}
                      </button>
                    ) : (
                      !section &&
                      !points.length &&
                      sources.length > 0 && <small>本步没有确认的分段，可参考下方原作。</small>
                    ))}
                  {!focus && section && (
                    <div className="wkPoint">
                      {time != null ? (
                        <>
                          <button className="path-play" onClick={() => play(section.url)}>
                            <Play size={15} />
                            本步视频 · {Math.floor(Number(time) / 60)}:
                            {String(Number(time) % 60).padStart(2, '0')}
                          </button>
                          <LinkBtn url={section.url}>原站定位</LinkBtn>
                        </>
                      ) : (
                        <LinkBtn url={section.url}>
                          本步图文 · {section.site} · {section.language}
                        </LinkBtn>
                      )}
                      <small>{section.title}</small>
                      {section.other && (
                        <LinkBtn url={section.other.url}>英文原作 · {section.other.site}</LinkBtn>
                      )}
                    </div>
                  )}
                  {!focus && !section && origin && (
                    <LinkBtn url={origin.url}>目标出处 · {origin.title}</LinkBtn>
                  )}
                  {!focus &&
                    points
                      .sort((a, b) => Number(b.g.language === '中文') - Number(a.g.language === '中文'))
                      .map(({ g, link }) => (
                        <div className="wkPoint" key={g.id}>
                          {link.part || g.video ? (
                            <button className="path-play" onClick={() => play(link.url)}>
                              <Play size={15} />
                              本步视频{link.part ? ' · P' + link.part : ''}　{g.author}
                            </button>
                          ) : (
                            <LinkBtn url={link.url}>
                              本步图文 · {g.sourceName} · {g.language}
                            </LinkBtn>
                          )}
                          <small>{link.quote}</small>
                        </div>
                      ))}
                </>
              )}
            </div>
          )}
          {!focus && video && (
            <div className="path-player">
              <div className="path-top">
                <LinkBtn url={video}>
                  打开原视频
                  {new URL(video).searchParams.has('p') ? ' · P' + new URL(video).searchParams.get('p') : ''}
                </LinkBtn>
                <button className="icon" title="收起视频" onClick={hide}>
                  <X size={15} />
                </button>
              </div>
              <iframe
                key={video}
                title="攻略分段"
                allow="fullscreen; encrypted-media; picture-in-picture"
                sandbox="allow-scripts allow-same-origin allow-presentation"
                src={videoEmbed(video)}
              />
            </div>
          )}
          {!focus && <Works p={p} s={s} play={play} />}
        </div>
      </div>
    </div>
  )
}

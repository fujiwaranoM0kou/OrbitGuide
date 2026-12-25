import { useState, useMemo, useRef, useEffect, type FormEvent } from 'react'
import {
  ArrowLeft,
  ChevronRight,
  ChevronLeft,
  PictureInPicture2,
  ImagePlus,
  SquarePen,
  Plus,
  Trash2,
  PlayCircle,
  X,
  SlidersHorizontal,
  CheckCircle2,
  Search,
} from 'lucide-react'
import { type Item, art, search, videoEmbed, category, rpc, tiers, tierOrder, publishedOrder } from './core'
import { Card, Chips, Cover, Empty, Favorite, Icon, LinkBtn, Row, Title, useApp } from './ui'
import { PerkPools, PerkSearch, perkFilter, usePools } from './PerkPools'

import { FieldDetails, FieldBrowser } from './FieldGuide'
export function Library() {
  const [field, showField] = useState(false)
  const { page, atlas, guides, all, open, edit, data, save, nav } = useApp()
  const history = page === 'recent' || page === 'fav'
  const codex = page === 'atlas'
  const [cat, setCat] = useState('全部'),
    [tag, setTag] = useState('全部'),
    [q, setQ] = useState(''),
    [limit, setLimit] = useState(48)
  const [expanded, setExpanded] = useState(false)
  const [type, setType] = useState('全部')
  const [order, orderBy] = useState('最新发布')
  const [mark, chooseTier] = useState('全部')
  const sourced = !codex && !history
  const canFilterPerks = codex && (cat === '武器' || cat === '装备')
  const [perkQuery, setPerkQuery] = useState('')
  const pools = usePools(canFilterPerks)
  const matchPool = useMemo(
    () => (canFilterPerks && pools && perkQuery.trim() ? perkFilter(pools, perkQuery) : undefined),
    [canFilterPerks, pools, perkQuery],
  )
  const list = useMemo(
    () =>
      history
        ? (page === 'recent' ? data.recent : data.favs)
            .map((i) => all.find((t) => t.id === i))
            .filter((t) => !!t)
        : codex
          ? atlas
          : guides.filter((t) => t.kind === page),
    [data.recent, data.favs, all, guides, atlas, page],
  )
  const cats = Array.from(new Set(list.map((t) => t.category)))
  const filtered = useMemo(
    () =>
      list.filter(
        (t) =>
          (cat === '全部' || t.category === cat) &&
          (type === '全部' ||
            (type === '有视频'
              ? t.videos?.length
              : type === '图文'
                ? t.url && !t.video
                : t.id.startsWith('u-'))) &&
          (mark === '全部' ||
            (mark === '未评级'
              ? !data.tiers[t.id]
              : mark === '原作有标注'
                ? t.sourceTier
                : data.tiers[t.id] === mark)),
      ),
    [list, cat, type, mark, data.tiers],
  )
  const tags = useMemo(() => {
    const map = new Map<string, number>()
    for (const t of filtered)
      for (const tag of t.tags) if (tag !== cat && tag.length <= 16) map.set(tag, (map.get(tag) || 0) + 1)
    return [...map].sort((a, b) => b[1] - a[1]).map((t) => t[0])
  }, [filtered, cat])
  const results = useMemo(() => {
    const rows = search(
      filtered.filter((t) => (tag === '全部' || t.tags.includes(tag)) && (!matchPool || matchPool(t.id))),
      q,
      data.favs,
      Infinity,
    )
    if (!sourced || order === '相关度') return rows
    return rows.slice().sort((a, b) => {
      if (order === '我的 Tier')
        return tierOrder(a, data.tiers) - tierOrder(b, data.tiers) || publishedOrder(a, b)
      if (!a.published || !b.published) return publishedOrder(a, b)
      return order === '最新发布' ? publishedOrder(a, b) : publishedOrder(b, a)
    })
  }, [filtered, tag, q, data.favs, data.tiers, order, sourced, matchPool])
  function reset() {
    setLimit(48)
    setTag('全部')
    setExpanded(false)
  }
  return (
    <div>
      <Title
        page={page}
        description={codex ? atlas.length.toLocaleString() + ' 条图鉴 · 含历史版本' : undefined}
      >
        {codex && (
          <button className="btn" onClick={() => showField(!field)}>
            {field ? '返回图鉴' : '首领与掉落表'}
            <ChevronRight size={16} />
          </button>
        )}
        {!history && !codex && (
          <button className="primary" onClick={() => edit()}>
            <Plus size={16} />
            添加攻略
          </button>
        )}
        {page === 'recent' && list.length > 0 && (
          <button className="btn" onClick={() => void save('recent', [])}>
            清空记录
          </button>
        )}
      </Title>
      {codex && field ? (
        <FieldBrowser />
      ) : (
        <>
          {page === 'guide' && (
            <div className="path-links">
              <button className="btn" onClick={() => nav('routes')}>
                按副本与主线步骤查看
              </button>
              <button className="btn" onClick={() => nav('puzzles')}>
                解谜攻略
              </button>
            </div>
          )}
          {list.length > 0 ? (
            <>
              <div className="split wrap">
                <Chips
                  arr={cats}
                  chosen={cat}
                  set={(c) => {
                    setCat(c)
                    setPerkQuery('')
                    reset()
                  }}
                />
                <div className="input filter">
                  <Search size={16} />
                  <input
                    placeholder="在此查找"
                    value={q}
                    onChange={(e) => {
                      setQ(e.target.value)
                      setLimit(48)
                    }}
                  />
                  {q && (
                    <button onClick={() => setQ('')}>
                      <X size={15} />
                    </button>
                  )}
                </div>
              </div>
              {canFilterPerks &&
                (pools ? (
                  <PerkSearch
                    value={perkQuery}
                    change={(v) => {
                      setPerkQuery(v)
                      setLimit(48)
                    }}
                  />
                ) : pools === null ? (
                  <small>本地词条索引读取失败，无法按词条筛选。</small>
                ) : null)}
              {sourced && (
                <div className="source-controls">
                  <select
                    aria-label="排序方式"
                    value={order}
                    onChange={(e) => {
                      orderBy(e.target.value)
                      setLimit(48)
                    }}
                  >
                    {['最新发布', '最早发布', '我的 Tier', '相关度'].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Tier 筛选"
                    value={mark}
                    onChange={(e) => {
                      chooseTier(e.target.value)
                      reset()
                    }}
                  >
                    {['全部', ...tiers, '未评级', '原作有标注'].map((m) => (
                      <option key={m} value={m}>
                        {m === '全部' ? '全部 Tier' : tiers.includes(m) ? '我的 ' + m : m}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="filterTags">
                {!history && !codex && (
                  <select
                    value={type}
                    onChange={(e) => {
                      setType(e.target.value)
                      reset()
                    }}
                  >
                    <option value="全部">全部形式</option>
                    <option>图文</option>
                    <option>有视频</option>
                    <option>我的攻略</option>
                  </select>
                )}
                {tags.length > 0 && (
                  <>
                    <button className={tag === '全部' ? 'lit' : ''} onClick={() => setTag('全部')}>
                      全部标签
                    </button>
                    {(expanded
                      ? tags
                      : [...new Set([...(tag !== '全部' ? [tag] : []), ...tags.slice(0, 5)])]
                    ).map((v) => (
                      <button
                        className={v === tag ? 'lit' : ''}
                        key={v}
                        onClick={() => {
                          setTag(tag === v ? '全部' : v)
                          setLimit(48)
                        }}
                      >
                        {v}
                      </button>
                    ))}
                    {tags.length > 5 && (
                      <button onClick={() => setExpanded(!expanded)}>
                        {expanded ? '收起' : '更多标签'} <SlidersHorizontal size={12} />
                      </button>
                    )}
                  </>
                )}
                <small>{results.length} 条</small>
              </div>
              <div className={history ? 'list' : codex ? 'catalog' : 'cards library'}>
                {results.slice(0, limit).map((t, i) =>
                  history ? (
                    <Row key={t.id} t={t} />
                  ) : codex ? (
                    <div className="entry" key={t.id}>
                      <button onClick={() => open(t)}>
                        <Icon item={t} />
                        <div className="grow">
                          <strong>{t.title}</strong>
                          <small>
                            {t.category} · {t.tags.slice(0, 3).join(' · ')}
                          </small>
                        </div>
                      </button>
                      <Favorite item={t} />
                    </div>
                  ) : (
                    <Card key={t.id} t={t} i={i} />
                  ),
                )}
              </div>
              {limit < results.length && (
                <button className="btn load" onClick={() => setLimit(limit + 60)}>
                  加载更多 · 剩余 {results.length - limit} 条
                </button>
              )}
              {!results.length && <Empty>没有匹配项，试试减少筛选条件。</Empty>}
            </>
          ) : (
            <Empty>
              {history
                ? page === 'fav'
                  ? '在攻略或图鉴上点书签，即可在此找到它。'
                  : '打开过的攻略和图鉴将按时间排列。'
                : codex
                  ? '正在加载图鉴…'
                  : '暂无攻略'}
            </Empty>
          )}
        </>
      )}
    </div>
  )
}
export function Reader({ t, ownedHash }: { t: Item; ownedHash?: number }) {
  const { data, mini, back, edit, overlay, save, step, setStep } = useApp()
  const [video, show] = useState('')
  const [reading, read] = useState(false)
  const [zoom, view] = useState('')
  const [confirm, setConfirm] = useState(false)
  const finished = data.done.includes(t.id)
  const sections = t.sections || []
  const curr = Math.max(0, Math.min(sections.length - 1, step))
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (mini) ref.current?.closest('main')?.scrollTo(0, 0)
  }, [step, mini])
  useEffect(() => {
    const stop = () => {
      show('')
      read(false)
      view('')
    }
    window.addEventListener('orbitPause', stop)
    return () => window.removeEventListener('orbitPause', stop)
  }, [])
  function toggle() {
    void save('done', finished ? data.done.filter((id) => id !== t.id) : [...data.done, t.id])
  }
  async function remove() {
    await save(
      'custom',
      data.custom.filter((c) => c.id !== t.id),
    )
    if (finished) toggle()
    if (data.favs.includes(t.id))
      void save(
        'favs',
        data.favs.filter((v) => v !== t.id),
      )
    back()
  }
  return (
    <div className="reader" ref={ref}>
      <div className="actions">
        <button className="btn" onClick={back}>
          <ArrowLeft size={16} />
          返回
        </button>
        <div className="grow" />
        {!mini && !t.managed && (t.id.startsWith('u-') || data.custom.some((g) => g.id === t.id)) && (
          <>
            {!t.assignments && (
              <button className="btn" onClick={() => edit(t)}>
                <SquarePen size={15} />
                编辑
              </button>
            )}
            <button className="btn danger" onClick={() => (confirm ? void remove() : setConfirm(true))}>
              <Trash2 size={16} />
              {confirm ? '确认删除' : '删除'}
            </button>
          </>
        )}
        <Favorite item={t} show={!mini} />
        <button className="btn" onClick={() => (mini ? void rpc('main', t.id) : overlay(t.id))}>
          <PictureInPicture2 size={16} />
          {mini ? '主窗口' : '小窗阅读'}
        </button>
      </div>
      {t.kind ? (
        <div className="readHero">
          {!mini && <Cover n={art(t)} />}
          <div>
            <div className="eyebrow">
              {[
                category(t),
                t.sourceName,
                t.author,
                t.published,
                t.level,
                t.minutes ? t.minutes + ' 分钟' : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </div>
            <h1>{t.title}</h1>
            {!mini && !t.sourceName && <p>{t.summary}</p>}
          </div>
        </div>
      ) : (
        <div className="atlasHero">
          <Icon item={t} />
          <div>
            <div className="eyebrow">{t.category}</div>
            <h1>{t.title}</h1>
            <p>{t.aliases?.slice(0, 2).join(' · ')}</p>
          </div>
        </div>
      )}
      <div className="readerBody">
        {!mini && (
          <div className="tags">
            {t.tags.map((tag, i) => (
              <span key={i}>{tag}</span>
            ))}
          </div>
        )}
        {t.kind && (
          <div className="tier-picker">
            <strong>我的 Tier</strong>
            {tiers.map((mark) => (
              <button
                key={mark}
                aria-pressed={data.tiers[t.id] === mark}
                onClick={() => {
                  const next = { ...data.tiers }
                  if (next[t.id] === mark) delete next[t.id]
                  else next[t.id] = mark
                  void save('tiers', next)
                }}
              >
                {mark}
              </button>
            ))}
            {t.sourceTier && <small>原题标注 · {t.sourceTier}</small>}
          </div>
        )}
        {t.kind && t.url && !t.video && (
          <section className="source-article">
            <div className="actions">
              {/^https:\/\/www\.(?:gamersky|vgover)\.com\//.test(t.url) && (
                <button className="primary" onClick={() => read(!reading)}>
                  {reading ? '收起原文' : '阅读原文'}
                </button>
              )}
              <LinkBtn url={t.url}>浏览器打开 · {t.sourceName}</LinkBtn>
            </div>
            {reading && /^https:\/\/www\.(?:gamersky|vgover)\.com\//.test(t.url) && (
              <iframe
                title="原站图文"
                referrerPolicy="no-referrer"
                sandbox={
                  t.url.startsWith('https://www.vgover.com/')
                    ? 'allow-scripts allow-same-origin'
                    : 'allow-scripts'
                }
                loading="lazy"
                src={t.url}
              />
            )}
          </section>
        )}
        {!t.kind && (
          <>
            <p className="summary">{t.summary}</p>
            {(t.category === '武器' || t.category === '装备') && (
              <PerkPools key={t.id + '-' + ownedHash} id={t.id} ownedHash={ownedHash} />
            )}
            <FieldDetails key={t.id + '-' + ownedHash} item={t} hash={ownedHash} />
            <div className="stats">
              {t.details?.map((d, i) => (
                <div key={i}>
                  <small>{d.label}</small>
                  <span>{d.value}</span>
                </div>
              ))}
            </div>
            {t.url && <LinkBtn url={t.url}>查看资料来源</LinkBtn>}
          </>
        )}
        {mini && sections.length > 0 && (
          <div className="stepper">
            <button className="icon" title="上一步" disabled={!curr} onClick={() => setStep(curr - 1)}>
              <ChevronLeft size={19} />
            </button>
            <small>
              步骤 {curr + 1} / {sections.length}
            </small>
            <button
              className="icon"
              title="下一步"
              disabled={curr + 1 === sections.length}
              onClick={() => setStep(curr + 1)}
            >
              <ChevronRight size={19} />
            </button>
          </div>
        )}
        {!!t.videos?.length && !mini && !!sections.length && (
          <div className="videoJump">
            <button
              onClick={() =>
                document
                  .getElementById('movies')
                  ?.scrollIntoView({ behavior: data.reduce ? 'instant' : 'smooth' })
              }
            >
              <PlayCircle size={17} />
              视频攻略 · {t.videos.length}
            </button>
          </div>
        )}
        {sections.map((s, i) =>
          mini && i !== curr ? null : (
            <section key={i} className="textSection enter">
              <h2>
                <b>{String(i + 1).padStart(2, '0')}</b>
                {s.title}
              </h2>
              <p>{s.body}</p>
              {s.image && (
                <figure>
                  <button onClick={() => view(s.image!)}>
                    <img src={s.image} alt={s.caption || s.title} />
                  </button>
                  <figcaption>{s.caption}</figcaption>
                </figure>
              )}
            </section>
          ),
        )}
        {!!t.videos?.length && (
          <section id="movies">
            <h2>
              <PlayCircle />
              视频攻略
            </h2>
            {t.videos.map((v, i) => (
              <div key={i} className="movie">
                {videoEmbed(v.url) && (
                  <button className="btn" onClick={() => show(video === v.url ? '' : v.url)}>
                    {video === v.url ? '收起' : '播放'}
                  </button>
                )}
                <LinkBtn url={v.url}>{v.title}</LinkBtn>
              </div>
            ))}
            {video && (
              <>
                <iframe
                  title="攻略视频"
                  allow="fullscreen; encrypted-media; picture-in-picture"
                  sandbox="allow-scripts allow-same-origin allow-presentation"
                  src={videoEmbed(video)}
                />
                <small>若平台限制嵌入播放，可点击视频标题在浏览器观看。</small>
              </>
            )}
          </section>
        )}
        {!!t.sources?.length && (
          <section className="sources">
            <h3>参考资料</h3>
            {t.sources.map((s, i) => (
              <LinkBtn url={s.url} key={i}>
                {s.title}
              </LinkBtn>
            ))}
          </section>
        )}
        {t.kind && (
          <button className={finished ? 'btn finished' : 'primary'} onClick={toggle}>
            <CheckCircle2 size={17} />
            {finished ? '已读完 · 撤销' : '标记为已读完'}
          </button>
        )}
      </div>
      {zoom && (
        <button className="zoom" onClick={() => view('')}>
          <img alt="放大图" src={zoom} />
          <X />
        </button>
      )}
    </div>
  )
}
export function Editor({ item, close }: { item: Item; close: () => void }) {
  const { data, save, toast, open } = useApp()
  const [picture, pic] = useState(item.sections?.[0].image || '')
  const [busy, setBusy] = useState(false)
  async function saveIt(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget),
      get = (s: string) => String(f.get(s) || '').trim()
    if (!get('title') || !get('category') || (!get('body') && !get('url') && !picture))
      return toast('需要标题、分类以及正文、图片或视频之一')
    if (get('url') && !/^https:\/\/[a-z0-9.-]+\//i.test(get('url'))) return toast('请填写 HTTPS 视频链接')
    const sections = get('body')
      .split(/\n\s*\n/)
      .filter(Boolean)
      .map((body, i) => ({ title: '步骤 ' + (i + 1), body }))
    const t: Item = {
      id: item.id || 'u-' + crypto.randomUUID(),
      kind: item.kind,
      level: get('level'),
      published: item.published || new Date().toLocaleDateString('sv-SE'),
      title: get('title'),
      summary: get('summary') || get('body').slice(0, 65) || '个人攻略',
      category: get('category'),
      tags: [
        ...new Set(
          get('tags')
            .split(/[,，\s#]+/)
            .filter(Boolean),
        ),
      ],
      minutes: Math.max(1, Math.ceil(get('body').length / 350)),
      sections,
      videos: get('url') ? [{ title: get('vid') || '查看视频', url: get('url') }] : [],
    }
    if (picture) {
      if (!sections.length) sections.push({ title: '图解', body: '' })
      t.sections![0].image = picture
    }
    setBusy(true)
    try {
      await save('custom', [t, ...data.custom.filter((c) => c.id !== t.id)])
      close()
      open(t)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="shade">
      <form className="editor modal" onSubmit={saveIt}>
        <div className="split">
          <h2>
            {item.id ? '编辑' : '添加'}
            {item.kind === 'build' ? '配装' : '关卡'}攻略
          </h2>
          <button type="button" className="icon" onClick={close}>
            <X size={18} />
          </button>
        </div>
        <label>
          标题
          <input name="title" required maxLength={60} defaultValue={item.title} />
        </label>
        <div className="split">
          <label>
            分类
            <input
              name="category"
              required
              list="cats"
              maxLength={15}
              placeholder={item.kind === 'build' ? '例如 猎人' : '例如 地牢'}
              defaultValue={item.category}
            />
          </label>
          <datalist id="cats">
            {(item.kind === 'build'
              ? ['猎人', '泰坦', '术士']
              : ['剧情', '新手', '突袭', '地牢', '先锋', '智谋', '熔炉竞技场']
            ).map((s) => (
              <option key={s}>{s}</option>
            ))}
          </datalist>
          <label>
            难度
            <select name="level" defaultValue={item.level}>
              {['入门', '进阶', '挑战'].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        </div>
        <label>
          标签
          <input
            name="tags"
            placeholder="用空格或逗号分隔"
            defaultValue={item.tags.join(' ')}
            maxLength={160}
          />
        </label>
        <label>
          摘要
          <input name="summary" defaultValue={item.summary} maxLength={120} />
        </label>
        <label>
          正文
          <textarea
            rows={6}
            name="body"
            placeholder="用空行拆分步骤，游戏中可逐步翻页"
            defaultValue={item.sections?.map((s) => s.body).join('\n\n')}
            maxLength={30000}
          />
        </label>
        <div className="split">
          <label>
            视频标题
            <input name="vid" defaultValue={item.videos?.[0]?.title} />
          </label>
          <label>
            视频地址
            <input type="url" placeholder="https://" name="url" defaultValue={item.videos?.[0]?.url} />
          </label>
        </div>
        <div className="split">
          <label className="btn">
            <ImagePlus size={16} />
            添加图片（2 MB 内）
            <input
              type="file"
              hidden
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (!file) return
                if (file.size > 2e6 || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
                  return toast('请选择小于 2 MB 的 PNG / JPG / WebP')
                const r = new FileReader()
                r.onload = () => pic(String(r.result))
                r.readAsDataURL(file)
              }}
            />
          </label>
          {picture && (
            <button type="button" onClick={() => pic('')}>
              <img className="preview" alt="预览" src={picture} />
              <X size={15} />
            </button>
          )}
          <button className="primary" disabled={busy}>
            保存到本机
          </button>
        </div>
      </form>
    </div>
  )
}

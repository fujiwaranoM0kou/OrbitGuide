import { useContext, useMemo, useState } from 'react'
import {
  ArrowRight,
  ChevronRight,
  Crosshair,
  BookOpen,
  CircleCheck,
  Milestone,
  Bookmark,
  Layers3,
} from 'lucide-react'
import { Connection } from './Account'
import { paths, book, card, label, position, stepId } from './routeIndex'
import { type Data, type Item, norm } from './core'
import { Cover, Icon, Title, useApp } from './ui'

const stories = paths.filter((p) => p.category === '主线' && !p.old && p.steps.length)
export function resume(data: Data) {
  const recent = data.recent.find(
    (id) => id.startsWith('path-') && stories.some((p) => 'path-' + p.key === id),
  )
  const p = recent ? book[recent.slice(5)] : book['new-light']
  const start = position(p, data)
  const n = p.steps.findIndex((s, i) => i >= start && !data.checks.includes(stepId(p, s)))
  const first = p.steps.findIndex((s) => !data.checks.includes(stepId(p, s)))
  return { p, n: n >= 0 ? n : first >= 0 ? first : start, finished: first < 0 }
}
const themes = [
  ['新手入门', 'vg-78336', 'new-light'],
  ['术语与简称', 'vg-134203', 'find-fireteam'],
  ['武器取舍', 'vg-154401', 'crafting'],
  ['异域装备获取', 'vg-76497', 'whisper'],
  ['护甲属性', 'bv-BV1Sg8Fz6Epu', 'armor-basics'],
  ['制作与蓝图', 'bv-BV1zL411C7sY', 'deep-stone-crypt'],
]
import { DailyPlan } from './Agenda'
export function Journey() {
  const { data, save, open, nav, guides, atlas } = useApp()
  const { state } = useContext(Connection)
  const profile = state.profile
  const role = profile?.characters.find((c) => c.id === profile.characterId)?.role
  const recent = resume(data)
  const [key, set] = useState(recent.p.key)
  const path = book[key]
  const story = path.steps
  const checked = (i: number) => data.checks.includes(stepId(path, story[i]))
  const count = story.filter((_, i) => checked(i)).length
  const next = story.findIndex((_, i) => !checked(i))
  const n = key === recent.p.key ? recent.n : next < 0 ? 0 : next
  const focus = story[n]
  const [search, query] = useState('')
  const [expanded, show] = useState(false)
  const owned = useMemo(() => new Set(profile?.items.flatMap((i) => [i.atlasId, 'a-' + i.hash])), [profile])
  const saved = atlas.filter(
    (i) => data.favs.includes(i.id) && ['武器', '装备'].includes(i.category) && !owned.has(i.id),
  )
  const quests =
    profile?.items.filter(
      (i) => i.quest && i.tracked && (!i.characterId || profile.characterId === i.characterId),
    ) || []
  const goals = profile?.milestones.filter((i) => !i.endsAt || Date.parse(i.endsAt) > Date.now()) || []
  const list = search.trim()
    ? atlas
        .filter((i) => [i.title, ...(i.aliases || [])].some((t) => norm(t).includes(norm(search))))
        .slice(0, 8)
    : []
  const builds = role
    ? guides
        .filter(
          (g) =>
            g.kind === 'build' && (g.category === role || g.tags.includes(role)) && !data.done.includes(g.id),
        )
        .sort((a, b) => Number(b.language !== '英文') - Number(a.language !== '英文'))
        .slice(0, 3)
    : []
  const curated = themes
    .map(([name, id, image]) => ({ name, image, item: guides.find((g) => g.id === id) }))
    .filter((x) => !!x.item)
  const done = curated.filter((g) => data.done.includes(g.item!.id)).length
  function step(i: number) {
    open({ ...card[path.key], jump: i })
  }
  function toggle(i: number) {
    const id = stepId(path, story[i])
    void save('checks', checked(i) ? data.checks.filter((s) => s !== id) : [...data.checks, id])
  }
  function source(g: Item) {
    return (
      <button className="fgJump" key={g.id} onClick={() => open(g)}>
        {g.title}
        <ChevronRight size={14} />
      </button>
    )
  }
  return (
    <div className="journeyPage">
      <Title page="journey">
        <select aria-label="选择战役" value={key} onChange={(e) => set(e.target.value)}>
          {stories.map((s) => (
            <option key={s.key} value={s.key}>
              {s.name}
            </option>
          ))}
        </select>
      </Title>
      <DailyPlan />
      <section className="jrHero">
        <Cover n={['new-light', 'witch-ritual', 'lightfall-calus'].includes(key) ? key : 'story'} />
        <div>
          <span className="eyebrow">
            <Milestone size={16} /> {label(focus)}　·　{path.name}
          </span>
          <h2>{focus.mission || focus.text}</h2>
          {focus.mission && focus.mission !== focus.text && <p>{focus.text}</p>}
          <div className="actions">
            <button className="primary" onClick={() => step(n)}>
              查看当前步骤 <ArrowRight size={16} />
            </button>
            <button className="btn" onClick={() => toggle(n)}>
              {checked(n) ? '取消完成' : '标为完成'}
            </button>
          </div>
        </div>
      </section>
      <div className="jrProgress">
        <span>
          个人进度　{count} / {story.length}
        </span>
        <progress value={count} max={story.length} />
        <small>按本机勾选统计</small>
        <button className="link" onClick={() => show(!expanded)}>
          {expanded ? '收起任务顺序' : '展开任务顺序'}
        </button>
      </div>
      {expanded && (
        <div className="jrStages">
          {story.map((s, i) => (
            <div key={s.id}>
              <button
                className="icon"
                aria-pressed={checked(i)}
                title={checked(i) ? '取消完成' : '标为完成'}
                onClick={() => toggle(i)}
              >
                <CircleCheck size={17} />
              </button>
              <button onClick={() => step(i)}>
                {label(s)}　{s.mission || s.text}
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="jrColumns">
        <div>
          <div className="sectionTitle">
            <h2>
              <BookOpen size={19} />
              新手书单
            </h2>
            <small>
              已读 {done} / {curated.length}
            </small>
          </div>
          <div className="jrGrid">
            {curated.map(({ name, item: g, image }) => (
              <button key={g!.id} onClick={() => open(g!)}>
                <Cover n={image} />
                <div>
                  <strong>
                    {name} {data.done.includes(g!.id) && '✓'}
                  </strong>
                  <small>
                    {g!.author || g!.sourceName} · {g!.video ? '视频' : '图文'}
                  </small>
                </div>
                <ChevronRight size={15} />
              </button>
            ))}
          </div>
          <div className="sectionTitle">
            <h2>
              <Layers3 size={19} />
              词条速查
            </h2>
          </div>
          <input
            value={search}
            placeholder="查游戏术语、英文名或简称"
            onChange={(e) => query(e.target.value)}
          />
          {list.map((i) => (
            <button className="jrItem" key={i.id} onClick={() => open(i)}>
              <Icon item={i} />
              <span>
                {i.title}
                <small>{i.summary}</small>
              </span>
            </button>
          ))}
          {!list.length && search.trim() && <small>没有相符的图鉴条目，可查阅上方「术语与简称」。</small>}
          {!!builds.length && (
            <>
              <div className="sectionTitle">
                <h2>
                  <Crosshair size={19} />
                  {role} · 未读配装
                </h2>
              </div>
              {builds.map(source)}
            </>
          )}
        </div>
        <div>
          <div className="sectionTitle">
            <h2>
              <Milestone size={19} />
              {role ? role + ' · ' : ''}本周目标
            </h2>
          </div>
          <section className="jrBox">
            {!profile ? (
              <>
                <p>连接 Bungie 后，查看角色正在追踪的任务和里程碑。</p>
                <button className="btn" onClick={() => nav('guardian')}>
                  连接守护者
                </button>
              </>
            ) : (
              <>
                {state.cached && <small>离线快照</small>}
                {quests.map((q, i) => (
                  <button key={i} className="fgJump" onClick={() => nav('guardian')}>
                    {q.name}
                    <small>已追踪</small>
                  </button>
                ))}
                {goals.slice(0, 6).map((m) => (
                  <button key={m.hash} className="fgJump" onClick={() => nav('world')}>
                    {m.name}
                    <small>{m.endsAt ? new Date(m.endsAt).toLocaleDateString('zh-CN') : '里程碑'}</small>
                  </button>
                ))}
                {!goals.length && !quests.length && <small>本次角色资料没有返回追踪任务或有效里程碑。</small>}
              </>
            )}
          </section>
          <div className="sectionTitle">
            <h2>
              <Bookmark size={18} />
              装备愿望单
            </h2>
          </div>
          <section className="jrBox">
            {saved.map((t) => (
              <button key={t.id} className="jrItem" onClick={() => open(t)}>
                <Icon item={t} />
                <span>
                  {t.title}
                  <small>
                    {t.details?.find((d) => d.label === '收藏来源')?.value || '查看图鉴与获取来源'}
                  </small>
                </span>
              </button>
            ))}
            <p>
              {profile ? '显示图鉴收藏中未匹配当前库存的装备。' : '从图鉴收藏武器或护甲，随时查看获取来源。'}
            </p>
            <button className="link" onClick={() => nav('atlas')}>
              浏览游戏图鉴
              <ArrowRight size={15} />
            </button>
          </section>
        </div>
      </div>
    </div>
  )
}

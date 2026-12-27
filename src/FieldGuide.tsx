import { useContext, useMemo, useState } from 'react'
import { Crosshair, MapPin, Boxes, ChevronRight, ArrowUpRight, Sparkles } from 'lucide-react'
import source from './data/field.json'
import { book, card, paths, label } from './routeIndex'
import { useApp, LinkBtn, Icon } from './ui'
import { Connection } from './Account'
import { norm, type Item } from './core'
import { PerkNumbers } from './PerkNumbers'
import { usePools } from './PerkPools'
import {
  encounterName,
  encounterItem,
  drops,
  craft,
  catalysts,
  origins,
  editions,
  fieldInfo,
  type Encounter,
} from './fieldIndex'
import { rpc } from './core'
import { EnemyReference } from './EnemyReference'
function GoalProgress({ record, ids }: { record?: number | null; ids: number[] }) {
  const { state } = useContext(Connection)
  const progress = record ? state.profile?.fieldProgress?.[record] : undefined
  if (!progress) return state.profile ? <small>当前档案没有对应进度</small> : null
  return (
    <div className="fieldGoal">
      {progress.complete === true && <strong>已完成</strong>}
      {progress.complete === false && <strong>进行中</strong>}
      {progress.goals
        .filter((g) => ids.includes(g.hash))
        .map((g) => (
          <span key={g.hash}>
            <progress value={g.value} max={g.total} /> {g.value} / {g.total}
          </span>
        ))}
      {state.cached && <small>来自离线快照</small>}
    </div>
  )
}
function UpdateButton() {
  const [busy, wait] = useState(false)
  const [message, show] = useState('')
  return (
    <div className="fieldUpdate">
      <button
        className="btn"
        disabled={busy}
        onClick={async () => {
          wait(true)
          try {
            const r = await rpc('field-refresh')
            show(
              r?.error ||
                (r?.checked ? (r.changed ? '更新已保存，重启后生效。' : '已核对，内容相同。') : '检查失败'),
            )
          } catch {
            show('未能检查掉落数据。')
          } finally {
            wait(false)
          }
        }}
      >
        {busy ? '核对中…' : '检查掉落与催化更新'}
      </button>
      <small aria-live="polite">
        {message ||
          (fieldInfo.warning
            ? '更新索引不可用，当前使用内置资料'
            : fieldInfo.checked
              ? '核对于 ' + new Date(fieldInfo.checked * 1000).toLocaleDateString()
              : 'deepsight.gg · 随包资料')}
      </small>
    </div>
  )
}
export function EncounterLoot({ routeKey }: { routeKey: string }) {
  const table = drops[routeKey]
  if (!table?.length) return null
  return (
    <details key={routeKey} className="fieldLoot">
      <summary>
        <Boxes size={15} />
        掉落表 <small>{new Set(table.flatMap((g) => g.items.map((i) => i.hash))).size} 项 · 含历史版本</small>
      </summary>
      <LootTable groups={table} routeKey={routeKey} />
    </details>
  )
}
function LootTable({ groups, routeKey }: { groups: Encounter[]; routeKey: string }) {
  const [sourceName, sourceUrl] = (source.sources as Record<string, string[]>)[routeKey] ?? [
    fieldInfo.checked ? 'deepsight.gg' : 'deepsight.gg 1.0.2026',
    'https://deepsight.gg/',
  ]
  const { atlas, open } = useApp()
  const { state } = useContext(Connection)
  const [index, pick] = useState(0)
  const [filter, choose] = useState('全部')
  const [onlyMissing, toggle] = useState(false)
  const profile = state.profile
  const owned = useMemo(() => new Set(profile?.items.map((o) => o.hash)), [profile])
  const byId = useMemo(() => new Map(atlas.map((a) => [a.id, a])), [atlas])
  const rows =
    groups[index]?.items.filter(
      (i) =>
        (filter === '全部' || i.armor === (filter === '护甲')) &&
        (!profile || !onlyMissing || !owned.has(i.hash)),
    ) || []
  return (
    <div className="fgTable">
      <div className="fgChips">
        {groups.map((g, n) => (
          <button key={n} aria-pressed={n === index} onClick={() => pick(n)}>
            {encounterName(routeKey, g.title)}
          </button>
        ))}
      </div>
      <div className="fgBar">
        {['全部', '武器', '护甲'].map((v) => (
          <button key={v} aria-pressed={filter === v} onClick={() => choose(v)}>
            {v}
          </button>
        ))}
        {profile && (
          <label>
            <input type="checkbox" checked={onlyMissing} onChange={(e) => toggle(e.target.checked)} />
            仅库存未见
          </label>
        )}
      </div>
      <div className="fgGrid">
        {rows.map((i) => {
          const entry = byId.get(i.link || '')
          const note = [i.armor ? '护甲' : '武器', i.need, profile && owned.has(i.hash) ? '库存已有' : '']
            .filter(Boolean)
            .join(' · ')
          return entry ? (
            <button
              className="fgGear"
              title={i.name + ' #' + i.hash}
              key={i.hash}
              onClick={() => open(entry, i.hash)}
            >
              <Icon item={entry} />
              <span>
                {i.name}
                <small>{note}</small>
              </span>
            </button>
          ) : (
            <div className="fgGear" key={i.hash}>
              <LinkBtn url={'https://www.light.gg/db/zh-chs/items/' + i.hash + '/'}>{i.name}</LinkBtn>
              <small>{note}</small>
            </div>
          )
        })}
      </div>
      {!rows.length && <p>该筛选下没有掉落记录。</p>}
      <small>
        资料 · <LinkBtn url={sourceUrl}>{sourceName}</LinkBtn> · 库存按物品编号匹配，掉落可能随版本变化。
      </small>
    </div>
  )
}

export function FieldBrowser() {
  const catalogue = paths.filter((p) => ['突袭', '地牢'].includes(p.category) || drops[p.key])
  const [key, select] = useState('salvations-edge')
  const [q, set] = useState('')
  const { open } = useApp()
  const route = book[key]
  const list = catalogue.filter((p) =>
    norm(
      [
        p.name,
        p.english,
        ...p.labels,
        ...p.steps.map((s) => s.text),
        ...(drops[p.key] || []).flatMap((g) => [g.title, ...g.items.map((i) => i.name)]),
      ].join(' '),
    ).includes(norm(q)),
  )
  const current = list.includes(route) ? route : list[0]
  return (
    <div className="fgBrowse">
      <div className="fgRail">
        <input
          placeholder="副本、首领或掉落物"
          aria-label="检索遭遇战"
          value={q}
          onChange={(e) => set(e.target.value)}
        />
        {window.pywebview && <UpdateButton />}
        {list.map((p) => (
          <button key={p.key} aria-pressed={p === current} onClick={() => select(p.key)}>
            {p.name}
            <small>{p.old ? '历史' : p.category}</small>
          </button>
        ))}
      </div>
      {current ? (
        <section key={current.key}>
          <div className="fgHeading">
            <div>
              <small>
                {current.category} · {current.english}
              </small>
              <h2>{current.name}</h2>
            </div>
            <button className="btn" onClick={() => open(card[current.key])}>
              副本攻略
              <ArrowUpRight size={15} />
            </button>
          </div>
          <div className="fgBosses">
            {current.steps.map((s, n) => (
              <button key={s.id} onClick={() => open({ ...card[current.key], jump: n })}>
                <span>{label(s)}</span>
                {s.text}
                <ChevronRight size={14} />
              </button>
            ))}
          </div>
          {drops[current.key] ? (
            <>
              <h3>遭遇战掉落</h3>
              <LootTable groups={drops[current.key]} routeKey={current.key} />
            </>
          ) : (
            <small>此活动在随包数据中没有可核验的掉落表。</small>
          )}
        </section>
      ) : (
        <p>没有匹配的关卡或装备。</p>
      )}
    </div>
  )
}
export function FieldDetails({ item, hash }: { item: Item; hash?: number }) {
  const { open, atlas, guides } = useApp()
  const id = hash ?? Number(item.id.slice(2))
  const cat = catalysts[id],
    pattern = craft[id]
  const places = origins.get(id) || []
  const byVersion = !hash ? [...(editions.get(item.id) ?? [])].filter((h) => h !== id) : []
  const isPerk = item.category === '词条'
  const pools = usePools(isPerk)
  const related = useMemo(() => {
    if (!isPerk || !pools) return []
    const groups = new Set(
      pools.groups
        .map((g, i) => (g.base.includes(id) || g.enhanced?.includes(id) ? i : -1))
        .filter((i) => i >= 0),
    )
    return atlas.filter(
      (a) => a.category === '武器' && pools.items[a.id]?.some((e) => e.groups.some((g) => groups.has(g))),
    )
  }, [pools, isPerk, id, atlas])
  const refs = useMemo(
    () =>
      guides
        .filter((g) => item.title.length > 1 && [g.title, ...g.tags].some((t) => t.includes(item.title)))
        .slice(0, 6),
    [guides, item.title],
  )
  const [full, more] = useState(false)
  if (item.category === '敌人') return <EnemyReference item={item} />
  if (!cat && !pattern && !places.length && !byVersion.length && !isPerk && !refs.length) return null
  return (
    <section className="fgFacts">
      {cat && (
        <div>
          <h3>
            <Sparkles size={15} />
            {cat.title}
          </h3>
          <p>{cat.description}</p>
          <GoalProgress record={cat.record} ids={cat.objectives} />
          {cat.goals.map(([title, value], i) => (
            <span className="fgStamp" key={i}>
              {title} × {value}
            </span>
          ))}
        </div>
      )}
      {pattern && (
        <div>
          <h3>
            <Crosshair size={15} />
            制作模式
          </h3>
          <GoalProgress record={pattern.record} ids={pattern.objective ? [pattern.objective] : []} />
          {pattern.count ? (
            <p>模式进度目标　{pattern.count}</p>
          ) : (
            <p>已关联配方，未取得明确的模式进度要求。</p>
          )}
          <LinkBtn url={'https://www.light.gg/db/zh-chs/items/' + pattern.recipe + '/'}>
            查看配方 #{pattern.recipe}
          </LinkBtn>
        </div>
      )}
      {!!(places.length || byVersion.length) && (
        <div>
          <h3>
            <MapPin size={15} />
            掉落记录
          </h3>
          {places.map((p) => (
            <button
              className="fgJump"
              key={p.key + p.title}
              onClick={() => open(encounterItem(p.key, p.title))}
            >
              {book[p.key]?.name} · {encounterName(p.key, p.title)} {p.need}
              <ChevronRight size={14} />
            </button>
          ))}
          {byVersion.map((h) => (
            <button key={h} className="fgJump" onClick={() => open(item, h)}>
              其他版本 #{h} · {book[origins.get(h)![0].key]?.name}
            </button>
          ))}
          <small>按物品编号匹配 · 含历史掉落，来源见对应副本页</small>
        </div>
      )}
      {isPerk && (
        <div>
          <PerkNumbers hash={id} />
          {!!related.length && (
            <>
              <h3>可出现此词条的武器 · {related.length}</h3>
              <div className="fgChips">
                {related.slice(0, full ? undefined : 10).map((g) => (
                  <button key={g.id} onClick={() => open(g)}>
                    {g.title}
                  </button>
                ))}
                {related.length > 10 && (
                  <button onClick={() => more(!full)}>{full ? '收起' : '查看全部'}</button>
                )}
              </div>
            </>
          )}
        </div>
      )}
      {!!refs.length && (
        <div>
          <h3>相关攻略</h3>
          {refs.map((g) => (
            <button className="fgJump" key={g.id} onClick={() => open(g)}>
              {g.title}
              <ChevronRight size={14} />
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

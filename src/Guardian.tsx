import { useRef, useDeferredValue, useMemo, useState, type ReactNode } from 'react'
import {
  AlarmClock,
  ArrowDownUp,
  ArrowUpRight,
  Award,
  Boxes,
  ChevronRight,
  ChevronLeft,
  CircleCheck,
  CircleDashed,
  Clock3,
  ChartColumn,
  Copy,
  Gem,
  History,
  Layers3,
  LockKeyhole,
  MapPin,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
  Zap,
} from 'lucide-react'
import { art, search, findGuide, rpc } from './core'
import { Cover, Empty, Favorite, Icon, useApp } from './ui'
import {
  armorTotals,
  availableBuilds,
  inventoryIndex,
  weaponComparison,
  type Inventory,
  type RowInfo,
} from './guardianRules'
import type { GuardianCharacter, HistoryEntry, OwnedItem, Profile } from './guardianTypes'
import { Career } from './Career'
import { RollPanel, rollLabel } from './Rolls'
import './guardian.css'
import { TierBadge, WeaponDetail } from './WeaponDetail'

const views = ['物品库', '配装建议', '收藏与进度', '近期活动', '生涯与战报']
function stamp(date: string) {
  const d = new Date(date)
  if (!Number.isFinite(d.getTime())) return ''
  return d.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

type Props = {
  profile: Profile
  history: HistoryEntry[]
  onCharacter: (id: string) => void
  historyError: string
}

export function Guardian({ profile, history, onCharacter, historyError }: Props) {
  const { atlas } = useApp()
  const [view, show] = useState(0)
  const inventory = useMemo(() => inventoryIndex(profile.items, atlas), [profile.items, atlas])
  const current = profile.characters.find((c) => c.id === profile.characterId) || profile.characters[0]
  if (!current) return <Empty>这个账号还没有可用的守护者。请先在游戏中创建角色。</Empty>
  return (
    <div className="guard">
      <div className="gd-characters">
        {profile.characters.map((c) => (
          <button
            key={c.id}
            aria-pressed={c.id === current.id}
            onClick={() => c.id !== current.id && onCharacter(c.id)}
            title={c.lastPlayed ? '最后游玩 ' + stamp(c.lastPlayed) : c.role}
          >
            <Cover
              n={
                c.role === '猎人'
                  ? 'hunter'
                  : c.role === '术士'
                    ? 'warlock'
                    : c.role === '泰坦'
                      ? 'titan'
                      : 'story'
              }
            />
            <div className="gd-character">
              <div className="gd-line">
                <b>{c.role}</b>
                {c.id === current.id && <CircleCheck size={16} />}
              </div>
              <small>{c.race || '守护者'}</small>
            </div>
            <span className="gd-power">
              <Zap size={16} fill="currentColor" />
              {c.light || '—'}
            </span>
          </button>
        ))}
      </div>
      <div className="gd-tabs">
        {[Boxes, Sparkles, Award, History, ChartColumn].map((Tab, i) => (
          <button key={i} aria-pressed={view === i} onClick={() => show(i)}>
            <Tab size={16} />
            {views[i]}
          </button>
        ))}
      </div>
      <section key={current.id} className="gd-body">
        {view < 2 && profile.inventoryWarning && (
          <div className="gd-warning" role="status">
            {profile.inventoryWarning}
          </div>
        )}
        <div hidden={view !== 0}>
          <InventoryPanel inventory={inventory} profile={profile} current={current} />
        </div>
        {view === 1 && (
          <>
            <EquipmentSlots profile={profile} />
            <BatchEquip profile={profile} />
            <Recommendations inventory={inventory} current={current} />
          </>
        )}
        {view === 4 && <Career profile={profile} history={history} />}
        {view === 2 && <Achievements profile={profile} />}
        {view === 3 && <Recent history={history} historyError={historyError} profile={profile} />}
      </section>
    </div>
  )
}

const clear = {
  term: '',
  place: '',
  category: '',
  slot: '',
  tier: '',
  stat: '',
  perk: '',
  threshold: '',
  dups: false,
  all: false,
  sort: '推荐',
}
const size = 9
function InventoryPanel({
  inventory: idx,
  current,
  profile,
}: {
  inventory: Inventory
  current: GuardianCharacter
  profile: Profile
}) {
  const [filters, set] = useState(clear)
  const [expanded, toggle] = useState(false)
  const [start, go] = useState(0)
  const [picked, pick] = useState('')
  const [compared, compare] = useState('')
  const text = useDeferredValue(filters.term)
  const options = useMemo(() => {
    const distinct = (f: (r: OwnedItem) => string[]) =>
      Array.from(new Set(profile.items.flatMap(f).filter(Boolean)))
    return {
      places: distinct((i) => [i.location]),
      slots: distinct((i) => [i.slot]),
      tiers: distinct((i) => [i.tier]),
      stats: distinct((i) => Object.keys(i.stats)),
      perks: distinct((i) => i.perks).sort((a, b) => a.localeCompare(b, 'zh-CN')),
    }
  }, [profile.items])
  const update = (patch: Partial<typeof filters>) => {
    set((prev) => ({ ...prev, ...patch }))
    go(0)
    pick('')
    compare('')
  }
  const baseRows = useMemo(() => {
    const level = text.match(/(?:^|\s)(?:t|tier:)([0-5])(?=\s|$)/i)
    const q = level ? text.replace(level[0], ' ').trim() : text.trim()
    const scope = idx.rows.filter(({ record: r, key }) => {
      if (level && r.gearTier !== Number(level[1])) return false
      if (!filters.all && r.characterId && r.characterId !== current.id) return false
      if (filters.category && r.category !== filters.category) return false
      if (filters.place && r.location !== filters.place) return false
      if (filters.tier && r.tier !== filters.tier) return false
      if (filters.slot && r.slot !== filters.slot) return false
      if (filters.perk && !r.perks.includes(filters.perk)) return false
      if (filters.dups && (idx.copies.get(key)?.length || 0) < 2) return false
      return (
        !filters.stat ||
        (Number.isFinite(r.stats[filters.stat]) && r.stats[filters.stat] >= Number(filters.threshold || 0))
      )
    })
    const rows = q
      ? search(
          scope.map((i) => i.entry),
          q,
          [],
          scope.length,
        ).map((e) => idx.byItem.get(idx.byEntry.get(e)!)!)
      : scope
    if (filters.sort === '光等') return rows.sort((a, b) => (b.record.light || 0) - (a.record.light || 0))
    if (filters.sort === '名称')
      return rows.sort((a, b) => a.record.name.localeCompare(b.record.name, 'zh-CN'))
    if (filters.stat) return rows.sort((a, b) => b.record.stats[filters.stat] - a.record.stats[filters.stat])
    if (filters.dups && !text) return rows.sort((a, b) => a.key.localeCompare(b.key, 'zh-CN'))
    const rank = (r: OwnedItem) =>
      (r.equipped ? 3 : 0) + (r.category === '武器' ? 2 : r.category === '装备' ? 1 : 0)
    return text.trim() ? rows : rows.sort((a, b) => rank(b.record) - rank(a.record))
  }, [idx, filters, text, current.id])
  const offset = Math.min(start, Math.floor(Math.max(0, baseRows.length - 1) / size) * size)
  const page = baseRows.slice(offset, offset + size)
  const selected = page.find((r) => r.entry.id === picked) || page[0]
  const twins = selected
    ? (idx.copies.get(selected.key) || []).filter((i) => i !== selected.record).map((i) => idx.byItem.get(i)!)
    : []
  const twin = twins.find((i) => i.entry.id === compared) || twins[0]
  const nFilters = [
    filters.tier,
    filters.slot,
    filters.stat,
    filters.place,
    filters.all,
    filters.perk,
    filters.sort !== '推荐',
  ].filter(Boolean).length
  const location = (i: OwnedItem) => {
    const owner = profile.characters.find((c) => c.id === i.characterId)
    return owner && owner.id !== current.id ? owner.role + ' · ' + i.location : i.location
  }
  return (
    <div className="enter">
      <div className="gd-tools">
        <label className="input">
          <Search size={16} />
          <input
            aria-label="搜索已有物品"
            placeholder="搜物品、词条或属性，如 烈日 手炮"
            value={filters.term}
            onChange={(e) => update({ term: e.target.value })}
          />
          {filters.term && (
            <button aria-label="清空搜索" onClick={() => update({ term: '' })}>
              <X size={15} />
            </button>
          )}
        </label>
        <button
          className="btn"
          aria-pressed={filters.dups}
          onClick={() => update({ category: '', dups: !filters.dups })}
        >
          <Copy size={15} />
          同名武器
        </button>
        <button className="btn" aria-pressed={expanded || !!nFilters} onClick={() => toggle(!expanded)}>
          <SlidersHorizontal size={15} />
          筛选{nFilters > 0 ? ' · ' + nFilters : ''}
        </button>
        <button className="gd-reset" onClick={() => update(clear)}>
          重置
        </button>
      </div>
      {expanded && (
        <div className="gd-filter enter">
          {(
            [
              ['place', '位置', options.places],
              ['slot', '部位', options.slots],
              ['tier', '品质', options.tiers],
              ['perk', '词条', options.perks],
              ['stat', '数值', options.stats],
            ] as const
          ).map(([key, label, values]) => (
            <select
              aria-label={label}
              key={key}
              value={filters[key]}
              onChange={(e) =>
                update({ [key]: e.target.value, ...(key === 'stat' ? { threshold: '', sort: '推荐' } : {}) })
              }
            >
              <option value="">全部{label}</option>
              {values.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          ))}
          {filters.stat && (
            <label className="gd-line">
              ≥{' '}
              <input
                aria-label="最低数值"
                type="number"
                placeholder="0"
                value={filters.threshold}
                onChange={(e) => update({ threshold: e.target.value })}
              />
            </label>
          )}
          <select aria-label="排序" value={filters.sort} onChange={(e) => update({ sort: e.target.value })}>
            <option value="推荐">{filters.stat ? '所选数值 ↓' : '默认排序'}</option>
            <option value="光等">光等 ↓</option>
            <option value="名称">名称排序</option>
          </select>
          <label className="gd-line">
            <input
              type="checkbox"
              checked={filters.all}
              onChange={(e) => update({ all: e.target.checked })}
            />
            含其他角色
          </label>
        </div>
      )}
      <div className="gd-groups">
        <div className="chips">
          {['', '武器', '装备', '其他'].map((t) => (
            <button
              key={t}
              className={filters.category === t ? 'active' : ''}
              onClick={() => update({ category: t, dups: false })}
            >
              {t || '全部'}
            </button>
          ))}
        </div>
        <small>
          {filters.all ? '所有角色' : current.role + '与共享物品'} ·{' '}
          {profile.inventoryWarning ? '已读取 ' : ''}
          {baseRows.length} 件
        </small>
      </div>
      {!selected ? (
        <Empty>
          {idx.rows.length ? '没有匹配的物品，请放宽筛选条件。' : '没有读到物品数据，请检查账号权限后刷新。'}
        </Empty>
      ) : (
        <div className="gd-columns">
          <div className="gd-panel gd-list">
            {page.map((row, index) => {
              const r = row.record
              const count = idx.copies.get(row.key)?.length || 0
              return (
                <button
                  key={row.entry.id}
                  aria-pressed={selected === row}
                  onClick={() => {
                    pick(row.entry.id)
                    compare('')
                  }}
                  onKeyDown={(e) => {
                    if (!['ArrowUp', 'ArrowDown'].includes(e.key) || e.altKey || e.metaKey || e.ctrlKey)
                      return
                    const next = index + (e.key === 'ArrowDown' ? 1 : -1)
                    if (!page[next]) return
                    e.preventDefault()
                    const buttons =
                      e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(':scope > button')
                    buttons?.[next]?.focus()
                    pick(page[next].entry.id)
                    compare('')
                  }}
                >
                  <Icon item={row.entry} />
                  <div className="grow">
                    <strong>
                      <TierBadge item={r} short />
                      {r.name}
                      {r.quantity > 1 ? ' ×' + r.quantity : ''}
                    </strong>
                    <small>
                      {[location(r), r.type || r.slot || r.category, count > 1 ? '同名 ' + count + ' 件' : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </div>
                  {r.locked && (
                    <span title="游戏内已锁定" className="gd-lock">
                      <LockKeyhole size={13} />
                    </span>
                  )}
                  {filters.stat ? (
                    <b className="gd-value">{r.stats[filters.stat]}</b>
                  ) : (
                    !!r.light && <span className="gd-value">{r.light}</span>
                  )}
                </button>
              )
            })}
            <div className="gd-pages">
              <button className="icon" onClick={() => go(offset - size)} disabled={!offset} title="上一页">
                <ChevronLeft size={16} />
              </button>
              <small>
                {1 + offset / size} / {Math.ceil(baseRows.length / size)}
              </small>
              <button
                className="icon"
                onClick={() => go(offset + size)}
                disabled={offset + size >= baseRows.length}
                title="下一页"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
          <div className="gd-panel gd-inspect">
            <Inspection
              key={selected.entry.id}
              wishlist={profile.wishlist}
              selected={selected}
              twins={twins}
              twin={twin}
              compare={compare}
              inventory={idx}
              location={location}
            />
          </div>
        </div>
      )}
    </div>
  )
}

export function Inspection({
  wishlist,
  controls,
  selected,
  twins,
  twin,
  compare,
  inventory,
  location,
}: {
  controls?: ReactNode
  wishlist?: Profile['wishlist']
  selected: RowInfo
  twins: RowInfo[]
  twin?: RowInfo
  compare: (s: string) => void
  inventory: Inventory
  location: (i: OwnedItem) => string
}) {
  const { open } = useApp()
  const { record: r, ref, tags } = selected
  const b = twin?.record
  const comparison = useRef<HTMLDetailsElement>(null)
  const weapon = r.category === '武器'
  const traits = inventory.traits
  const stats = Array.from(new Set([...Object.keys(r.stats), ...Object.keys(b?.stats || {})]))
  const unique = (s: string[]) => Array.from(new Set(s))
  const perkList = (item: OwnedItem, other?: OwnedItem) => (
    <div className="gd-perks">
      {item.perks.length ? (
        unique(item.perks).map((p) => {
          const trait = traits.get(p)
          const shared = other?.perks.includes(p)
          return (
            <button
              key={p}
              className={other && !shared ? 'gd-different' : ''}
              disabled={!trait}
              onClick={() => trait && open(trait)}
              title={trait?.summary || p}
            >
              {p}
              {trait && <ArrowUpRight size={12} />}
            </button>
          )
        })
      ) : (
        <small>接口未返回可识别的词条</small>
      )}
    </div>
  )
  return (
    <div className={'enter' + (weapon ? ' inspectGear' : '')}>
      {weapon ? (
        <WeaponDetail row={selected} location={location(r)} />
      ) : (
        <>
          <div className="gd-head">
            <Icon item={selected.entry} />
            <div className="grow">
              <h3>
                {r.name} <TierBadge item={r} short />
              </h3>
              <small>
                {[location(r), r.light ? '光等 ' + r.light : '', r.locked ? '已锁定' : '']
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </div>
            {ref && <Favorite item={ref} />}
          </div>
          <div className="gd-sub">{tags.filter((t) => t !== '通用').join(' / ')}</div>
          {ref && (
            <button className="link" onClick={() => open(ref, r.hash)}>
              查看图鉴 <ArrowUpRight size={14} />
            </button>
          )}
        </>
      )}
      {controls === undefined ? <EquipmentActions row={r} key={r.instanceId} /> : controls}
      {wishlist && r.roll && (
        <details className="wdFold wdWishlist">
          <summary>
            社区评价{' '}
            <span>
              {rollLabel(r.roll)}
              {r.roll.compareTo ? ' · 重复待比较' : ''}
            </span>
          </summary>
          <RollPanel
            item={r}
            info={wishlist}
            onCompare={() => {
              const target = twins.find((t) => t.record.instanceId === r.roll?.compareTo)
              if (target) compare(target.entry.id)
              if (comparison.current) comparison.current.open = true
              comparison.current?.scrollIntoView({ block: 'start' })
            }}
          />
        </details>
      )}
      {b && (
        <details className="wdFold wdCompare" ref={comparison}>
          <summary>
            同名对比 <span>{twins.length} 件可比较</span>
          </summary>
          <div className="gd-comparison">
            <h4>
              <ArrowDownUp size={15} />
              同名对比
            </h4>
            <select
              aria-label="对比另一把同名武器"
              value={twin?.entry.id}
              onChange={(e) => compare(e.target.value)}
            >
              {twins.map((row, i) => (
                <option key={row.entry.id} value={row.entry.id}>
                  {i + 1} · {location(row.record)} ·{' '}
                  {row.record.gearTier != null ? 'T' + row.record.gearTier + ' · ' : ''}
                  {row.record.light ? '光等 ' + row.record.light : row.record.tier}{' '}
                  {row.record.locked ? ' · 已锁' : ''}
                  {wishlist && row.record.roll ? ' · ' + rollLabel(row.record.roll) : ''}
                </option>
              ))}
            </select>
            {twin && <p>{weaponComparison(selected, twin)}</p>}
            {wishlist && b.roll && (
              <small>
                对比武器 · {r.hash === b.hash ? '同版' : '不同版本'} · {rollLabel(b.roll)}
              </small>
            )}
            <small>紫色标出各自独有的词条。</small>
          </div>
          {(r.category !== '其他' || r.perks.length > 0) && (
            <>
              <h4>{b ? '当前词条' : '物品词条'}</h4>
              {perkList(r, b)}
            </>
          )}
          {b && (
            <>
              <h4>对比词条</h4>
              {perkList(b, r)}
            </>
          )}
          {stats.length > 0 && (
            <div className="gd-stats">
              <h4>物品数值</h4>
              {b && (
                <div className="gd-stat">
                  <small>属性</small>
                  <small>当前</small>
                  <small>对比</small>
                  <small>差值</small>
                </div>
              )}
              {stats.map((name) => {
                const x = r.stats[name],
                  y = b?.stats[name]
                const delta = Number.isFinite(x) && y != null ? x - y : null
                return (
                  <div key={name} className="gd-stat">
                    <span>{name}</span>
                    <b>{x ?? '—'}</b>
                    {b && (
                      <>
                        <span>{y ?? '—'}</span>
                        <span className={delta ? 'lit' : ''}>
                          {delta == null ? '—' : (delta > 0 ? '+' : '') + Number(delta.toFixed(2))}
                        </span>
                      </>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </details>
      )}
      {!weapon && (
        <>
          {r.perks.length > 0 && perkList(r)}
          {Object.keys(r.stats).length > 0 && (
            <div className="gd-stats">
              {Object.entries(r.stats).map(([label, v]) => (
                <div className="gd-stat" key={label}>
                  <span>{label}</span>
                  <b>{v}</b>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

function Recommendations({ current, inventory }: { current: GuardianCharacter; inventory: Inventory }) {
  const { guides, open, nav, atlas } = useApp()
  const [mine, restrict] = useState(false)
  const ranked = useMemo(
    () => availableBuilds(guides, inventory, current.role, current.id, atlas),
    [guides, inventory, current.role, current.id, atlas],
  )
  const matched = ranked.filter((v) => v.namedMatch)
  const choices = mine ? matched : ranked
  const equipped = inventory.rows.filter(
    ({ record: r }) => r.equipped && r.category === '装备' && r.characterId === current.id,
  )
  const { totals, count } = armorTotals(equipped)
  return (
    <div className="enter">
      <div className="gd-caption">
        <div>
          <h2>适合{current.role}的配装</h2>
          <small>对照标题和标签中能识别的异域装备。模组、技能和具体词条请查看原作。</small>
        </div>
        <button className="btn" onClick={() => nav('lab')}>
          <SlidersHorizontal size={15} />
          配装实验室
        </button>
      </div>
      <div className="chips" style={{ marginBottom: 14 }}>
        <button className={!mine ? 'active' : ''} aria-pressed={!mine} onClick={() => restrict(false)}>
          全部配装 · {ranked.length}
        </button>
        <button className={mine ? 'active' : ''} aria-pressed={mine} onClick={() => restrict(true)}>
          已持有所提异域 · {matched.length}
        </button>
      </div>
      {choices.length === 0 ? (
        <Empty>{mine ? '暂未匹配到异域装备已备齐的攻略。' : '还没有该职业的配装攻略。'}</Empty>
      ) : (
        <div className="gd-builds">
          {choices.map(({ guide, pieces, missing, gun, element }) => (
            <article key={guide.id} className="gd-panel gd-build">
              <button className="gd-build-art" onClick={() => open(guide)}>
                <Cover n={art(guide)} />
                <b>{guide.title}</b>
                <ArrowUpRight size={17} />
              </button>
              <div>
                <p>{guide.summary}</p>
                <div className="gd-line">
                  <Layers3 size={16} />
                  <span>
                    {pieces.length
                      ? '已持有 · ' + pieces.join('、')
                      : missing.length
                        ? ''
                        : '标题和标签中未识别到具体异域'}
                    {!!missing.length && <small>未在本角色与保险库找到 · {missing.join('、')}</small>}
                  </span>
                </div>
                {element && (
                  <div className="gd-line">
                    <Gem size={16} />
                    <span>
                      {gun
                        ? '同属性武器 · ' + gun.record.name + '（' + gun.record.location + '）'
                        : '本次库存未匹配到' + element + '武器'}
                    </span>
                  </div>
                )}
                <button className="link" onClick={() => open(guide)}>
                  查看原作
                  <ChevronRight size={15} />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
      {!!equipped.length && (
        <div className="gd-panel gd-armor">
          <h3>身上的护甲</h3>
          {count > 0 && (
            <>
              <div className="gd-attributes">
                {totals.map(({ name, value }) => (
                  <div key={name}>
                    <small>{name}</small>
                    <b>{value ?? '—'}</b>
                  </div>
                ))}
              </div>
              <small className="gd-attrs-hint">
                仅合计 {count} 件护甲返回的属性。角色面板还会受到分支、碎片等影响，未返回的属性以横线标记。
              </small>
            </>
          )}
          <div className="gd-armor-grid">
            {equipped.map(({ ref, entry, record }) => (
              <button
                key={entry.id}
                disabled={!ref}
                onClick={() => ref && open(ref, record.hash)}
                title={record.name}
              >
                <Icon item={entry} />
                <div className="grow">
                  <strong>{record.name}</strong>
                  <small>{record.type || record.slot}</small>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
      <small className="gd-fineprint">
        仅参考{current.role}携带的物品与账号共享库存。切换角色后，推荐内容也会随之更新。
      </small>
    </div>
  )
}

function ProgressMetric({
  label,
  amount,
  total,
  score,
}: {
  label: string
  amount: number
  total: number
  score?: number
}) {
  return (
    <div className="gd-panel gd-metric">
      <div className="gd-line">
        <Award size={17} />
        {label}
        <small>
          {score != null
            ? '积分 ' + score.toLocaleString()
            : total > 0
              ? Math.floor((100 * amount) / total) + '%'
              : ''}
        </small>
      </div>
      <div>
        <b>{amount.toLocaleString()}</b> <small>/ {total.toLocaleString()}</small>
      </div>
      {total > 0 && <progress aria-label={label} value={amount} max={total} />}
    </div>
  )
}

function Achievements({ profile: p }: { profile: Profile }) {
  const { collections: c, records: r } = p
  return (
    <div className="enter">
      <div className="gd-grid">
        {c && <ProgressMetric label="已解锁收藏" amount={c.obtained} total={c.total} />}
        {r && <ProgressMetric label="已完成成就" amount={r.completed} total={r.total} score={r.score} />}
      </div>
      {(c || r) && (
        <small className="gd-fineprint">
          按接口可见条目汇总。收藏表示曾经解锁，物品库显示当前持有的实物。
        </small>
      )}
      {p.currencies.length > 0 && (
        <div className="gd-panel gd-armor">
          <h3>账号货币</h3>
          <div className="gd-wallet">
            {p.currencies.map((c, i) => (
              <div className="gd-line" key={c.hash + '-' + i}>
                <Icon
                  item={{
                    id: 'currency-' + c.hash,
                    title: c.name,
                    category: '货币',
                    tags: [],
                    icon: c.icon,
                    summary: '',
                  }}
                />
                <div>
                  <small>{c.name}</small>
                  <strong>{c.quantity.toLocaleString()}</strong>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {p.milestones.length > 0 && (
        <div className="gd-panel gd-armor">
          <h3>里程碑</h3>
          {p.milestones.map((m, i) => (
            <div key={m.hash + '-' + i} className="gd-milestone">
              <span>{m.name}</span>
              {m.endsAt && stamp(m.endsAt) && (
                <small>
                  <AlarmClock size={14} />
                  {stamp(m.endsAt)} 到期
                </small>
              )}
            </div>
          ))}
        </div>
      )}
      {!r && !c && !p.milestones.length && !p.currencies.length && (
        <Empty>还没有可显示的进度或货币数据。</Empty>
      )}
    </div>
  )
}

function Recent({ history, historyError, profile }: Pick<Props, 'history' | 'historyError' | 'profile'>) {
  const { guides, open, data } = useApp()
  const active = profile.activity
  const current = active?.guideId && findGuide(guides, active.guideId, data.tiers)
  return (
    <div className="enter">
      {!!active?.hash && (
        <div className="gd-panel gd-now">
          <MapPin size={19} />
          <div className="grow">
            <small>同步档案时的活动</small>
            <strong>{active.name}</strong>
          </div>
          {current && (
            <button className="btn" onClick={() => open(current)}>
              查看攻略
              <ChevronRight size={14} />
            </button>
          )}
        </div>
      )}
      {historyError && <p role="status">{historyError}</p>}
      {history.length > 0 ? (
        <div className="gd-panel">
          {history.map((e, i) => {
            const guide = e.guideId && findGuide(guides, e.guideId, data.tiers)
            const status = e.completed == null ? '' : e.completed ? '已完成' : '未完成'
            const duration =
              e.duration != null
                ? Math.floor(e.duration / 60) + ' 分 ' + Math.floor(e.duration % 60) + ' 秒'
                : ''
            const stats = [
              e.kills != null ? '击杀 ' + e.kills : '',
              e.deaths != null ? '死亡 ' + e.deaths : '',
              e.assists != null ? '助攻 ' + e.assists : '',
            ].filter(Boolean)
            const State = e.completed === true ? CircleCheck : e.completed === false ? CircleDashed : Clock3
            return (
              <div
                className={'gd-log' + (e.completed ? ' gd-success' : '')}
                key={(e.instanceId || e.hash) + '-' + i}
              >
                <State size={19} />
                <div className="grow">
                  <strong>{e.name}</strong>
                  <small>
                    {Array.from(new Set([stamp(e.playedAt), e.mode, status, duration].filter(Boolean))).join(
                      ' · ',
                    )}
                  </small>
                </div>
                {!!stats.length && <small>{stats.join('　')}</small>}
                {guide && (
                  <button className="link" onClick={() => open(guide)}>
                    攻略
                    <ArrowUpRight size={14} />
                  </button>
                )}
              </div>
            )
          })}
        </div>
      ) : (
        !historyError && <Empty>该角色暂时没有可显示的近期活动。</Empty>
      )}
    </div>
  )
}
function EquipmentAction({ action, arg, label }: { action: string; arg: string | string[]; label: string }) {
  const { toast } = useApp()
  const [busy, set] = useState(false)
  async function launch() {
    set(true)
    try {
      const reply = await rpc('equipment', { action, arg })
      if (!reply?.cancelled)
        toast(
          reply?.error ||
            (reply?.data ? 'Bungie 已确认，正在同步装备。' : '未收到 Bungie 回复，请在游戏中确认。'),
        )
    } catch {
      toast('没有收到操作结果，请先核对游戏。')
    } finally {
      set(false)
    }
  }
  return (
    <button className="btn" disabled={busy} onClick={launch}>
      {busy ? '等待确认…' : label}
    </button>
  )
}
function EquipmentActions({ row: r }: { row: OwnedItem }) {
  if (r.quest && r.instanceId && r.location === '背包')
    return (
      <EquipmentAction
        action={r.tracked ? 'untrack' : 'track'}
        arg={r.instanceId}
        label={r.tracked ? '取消追踪任务' : '在游戏中追踪任务'}
      />
    )
  if (!r.instanceId || r.quantity !== 1 || !['武器', '装备'].includes(r.category)) return null
  return (
    <details className="game-actions">
      <summary>在游戏中操作</summary>
      <small>需要 MoveEquipDestinyItems 权限，提交前会显示确认窗口。</small>
      <div className="actions">
        {r.location === '背包' && (
          <>
            <EquipmentAction action="equip" arg={r.instanceId} label="穿戴" />
            <EquipmentAction action="store" arg={r.instanceId} label="存入仓库" />
          </>
        )}
        {r.location === '仓库' && <EquipmentAction action="take" arg={r.instanceId} label="从仓库取出" />}
        {r.location === '邮政' ? (
          <EquipmentAction action="pull" arg={r.instanceId} label="从邮政领取" />
        ) : (
          r.lockable && (
            <EquipmentAction
              action={r.locked ? 'unlock' : 'lock'}
              arg={r.instanceId}
              label={r.locked ? '解除锁定' : '锁定物品'}
            />
          )
        )}
      </div>
    </details>
  )
}
function EquipmentSlots({ profile }: { profile: Profile }) {
  if (!profile.loadouts?.length) return null
  return (
    <details className="game-actions">
      <summary>游戏内配装 · {profile.loadouts.length} 套</summary>
      {profile.loadouts.map((v) => (
        <div className="slot-row" key={v.index}>
          <b>配装 {v.index + 1}</b>
          <small>
            {v.items.join(' · ')}
            {!!v.plugs?.length && (
              <>
                <br />
                模组与技能 · {v.plugs.join(' · ')}
              </>
            )}
          </small>
          <EquipmentAction action="equipLoadout" arg={String(v.index)} label="应用到游戏" />
        </div>
      ))}
    </details>
  )
}
function BatchEquip({ profile }: { profile: Profile }) {
  const [picked, choose] = useState<Record<string, string>>({})
  const rows = profile.items.filter(
    (i) =>
      i.characterId === profile.characterId &&
      i.location === '背包' &&
      i.instanceId &&
      ['武器', '装备'].includes(i.category) &&
      i.slot,
  )
  const slots = [...new Set(rows.map((r) => r.slot))]
  const values = Object.values(picked).filter((v) => rows.some((r) => r.instanceId === v))
  if (slots.length < 2) return null
  return (
    <details className="game-actions">
      <summary>从角色背包批量穿戴</summary>
      <small>选中两个或更多槽位。操作可能部分成功，提交后请核对游戏中的穿戴情况。</small>
      <div className="api-fields">
        {slots.map((k) => (
          <label key={k}>
            {k}
            <select value={picked[k] || ''} onChange={(e) => choose({ ...picked, [k]: e.target.value })}>
              <option value="">不更改</option>
              {rows
                .filter((r) => r.slot === k)
                .map((i) => (
                  <option key={i.instanceId} value={i.instanceId}>
                    {i.name} · {i.light || '—'} · {i.instanceId.slice(-6)}
                  </option>
                ))}
            </select>
          </label>
        ))}
      </div>
      {values.length > 1 && (
        <EquipmentAction action="equipMany" arg={values} label={'穿戴所选 ' + values.length + ' 件'} />
      )}
    </details>
  )
}

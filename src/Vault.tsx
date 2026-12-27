import { useState, useMemo, useDeferredValue, useContext, useEffect, useRef } from 'react'
import {
  Vault,
  ArrowRight,
  ArrowRightLeft,
  RefreshCw,
  Search,
  LockKeyhole,
  X,
  Check,
  ChevronDown,
  ShieldCheck,
  Star,
  Clock3,
  CircleCheckBig,
  ListChecks,
  SlidersHorizontal,
  ClipboardCopy,
  ListRestart,
  Columns3,
  Bookmark,
  PackageOpen,
  Unlock,
  Crosshair,
  Layers,
  PackageCheck,
} from 'lucide-react'
import { ComparePanel, GoalPanel, SetPanel } from './VaultProjects'
import { goalMatches } from './vaultProjectsLogic'
import { Connection } from './Account'
import { Inspection } from './Guardian'
import { inventoryIndex, type RowInfo } from './guardianRules'
import type { OwnedItem, Profile, GuardianCharacter } from './guardianTypes'
import { Icon, Title, useApp } from './ui'
import { search, rpc } from './core'
import {
  SmartVault,
  VaultPerks,
  ArmorPanel,
  SpacePanel,
  BatchPreview,
  GearCompare,
  type Planned,
} from './VaultPanels'
import {
  matchesCombo,
  perkTerm,
  gearInstance as gear,
  movableInstance as movable,
  locationKey as location,
  type PerkTerm,
  type planBatch,
} from './vaultPlanning'
import { RollBar, RollBadge, CopyContext } from './Rolls'
import RollUpdates from './RollUpdates'
import {
  defaultExtra,
  markLabels,
  matchesExtra,
  matchesRoll,
  rollLabel,
  vaultTable,
  type Extra,
} from './vaultRules'
import './vault.css'

const slotOrder = [
  '动能武器',
  '能量武器',
  '威能武器',
  '头盔',
  '臂铠',
  '胸部护甲',
  '腿部护甲',
  '职业护甲',
  '机灵',
  '载具',
  '飞船',
]
type Destination = { id: string; name: string; character?: GuardianCharacter }
type Operation = 'move' | 'equip' | 'lock' | 'unlock' | 'pull'
const filters = [
  '全部状态',
  '已装备',
  '已锁定',
  '未锁定',
  '同版副本',
  '同名武器',
  '大师杰作',
  '已塑形',
  '已强化',
  '推荐已选齐',
  '推荐需切换',
  '达成目标',
  '套装使用中',
]
const prefix: Record<string, string> = {
  'is:locked': '已锁定',
  'is:unlocked': '未锁定',
  'is:dupe': '同名武器',
  'is:sameversion': '同版副本',
  'is:enhanced': '已强化',
  'is:starred': '星标',
  'is:later': '稍后检查',
  'is:equipped': '已装备',
  'is:crafted': '已塑形',
  'is:masterwork': '大师杰作',
  'is:goal': '达成目标',
  'is:set': '套装使用中',
}

function findItems(
  index: ReturnType<typeof inventoryIndex>,
  query: string,
  category: string,
  state: string,
  sort: string,
  rating: string,
  extra: Extra,
  mark: (item: OwnedItem) => string,
  goals: Set<string>,
  inSet: Set<string>,
) {
  const tests: ((v: RowInfo) => boolean)[] = []
  const combo: PerkTerm[] = []
  const words: string[] = []
  const versions = new Map<number, number>()
  for (const { record: r } of index.rows) {
    if (r.category === '武器' && r.instanceId && r.location !== '账号物品')
      versions.set(r.hash, (versions.get(r.hash) || 0) + 1)
  }
  function match(label: string) {
    tests.push(({ record: r, key }) => {
      switch (label) {
        case '已装备':
          return r.equipped
        case '已锁定':
          return r.locked
        case '达成目标':
          return goals.has(r.instanceId)
        case '套装使用中':
          return inSet.has(r.instanceId)
        case '未锁定':
          return !!r.lockable && !r.locked
        case '同名武器':
          return (index.copies.get(key)?.length || 0) > 1
        case '同版副本':
          return r.category === '武器' && (versions.get(r.hash) || 0) > 1
        case '星标':
        case '稍后检查':
          return markLabels[mark(r)] === label
        case '推荐已选齐':
        case '推荐需切换':
          return matchesRoll(r.roll, label === '推荐已选齐' ? 'ready' : 'switch')
        default:
          return r.tags.includes(label)
      }
    })
  }
  if (rating) tests.push(({ record }) => matchesRoll(record.roll, rating))
  if (state !== filters[0]) match(state)
  for (const token of query.trim().normalize('NFKC').split(/\s+/).filter(Boolean)) {
    const term = token.toLowerCase()
    const level = term.match(/^(?:tier:|t)([0-5])$/)
    if (level) {
      tests.push(({ record }) => record.gearTier === Number(level[1]))
      continue
    }
    if (
      /^is:(?:godroll|wishlist|core|compare|trashlist|pve|pvp|unlisted|miss|keep|ready|switch|incomplete|protected|reference)$/.test(
        term,
      )
    ) {
      const kind = term === 'is:godroll' ? 'god' : term === 'is:trashlist' ? 'review' : term.slice(3)
      tests.push(({ record }) => matchesRoll(record.roll, kind))
      continue
    }
    if (Object.hasOwn(prefix, term)) {
      match(prefix[term])
      continue
    }
    const required = perkTerm(term)
    if (required) {
      combo.push(required)
      continue
    }
    if (/^hash:\d+$/.test(term)) {
      tests.push(({ record: r }) => r.hash === Number(term.slice(5)))
      continue
    }
    const range = /^(?:power:|光等:?|stat:([^<>=]+))(>=|<=|>|<|=)?(\d+)$/.exec(term)
    if (range) {
      const [, stat, op, n] = range
      const num = Number(n)
      tests.push(({ record: r }) => {
        const x = stat ? r.stats[stat] : r.light
        if (x == null) return false
        return op === '>'
          ? x > num
          : op === '<'
            ? x < num
            : op === '<='
              ? x <= num
              : op === '>='
                ? x >= num
                : x === num
      })
      continue
    }
    words.push(token)
  }
  const candidates = index.rows.filter((v) => {
    const r = v.record
    if (r.location === '账号物品' || (!r.characterId && r.location !== '仓库')) return false
    if (category === '邮政' ? r.location !== '邮政' : category !== '全部' && r.category !== category)
      return false
    return matchesExtra(r, extra, mark(r)) && tests.every((test) => test(v)) && matchesCombo(r, combo)
  })
  const visible = words.length
    ? new Set(
        search(
          candidates.map((v) => v.entry),
          words.join(' '),
          [],
          Infinity,
        ),
      )
    : null
  const rows = visible ? candidates.filter((v) => visible.has(v.entry)) : candidates
  const columns = new Map<string, Map<string, RowInfo[]>>()
  for (const v of rows) {
    const r = v.record
    const id = location(r)!
    const group = r.location === '邮政' ? '邮政' : r.slot || r.type || '其他'
    if (!columns.has(id)) columns.set(id, new Map())
    const groups = columns.get(id)!
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group)!.push(v)
  }
  const score = (r: OwnedItem) =>
    sort === '光等优先'
      ? (r.light ?? -1)
      : sort === '异域优先'
        ? Number(r.tier === '异域')
        : sort === '星标优先'
          ? Number(mark(r) === 'star')
          : sort === '推荐优先'
            ? ['core', 'keep', 'god'].indexOf(r.roll?.status || '')
            : 0
  for (const groups of columns.values())
    for (const group of groups.values()) {
      group.sort(
        ({ record: a }, { record: b }) =>
          Number(b.equipped) - Number(a.equipped) ||
          score(b) - score(a) ||
          a.name.localeCompare(b.name, 'zh-CN'),
      )
    }
  return columns
}

export function VaultPage() {
  const { state: s, run } = useContext(Connection)
  const { nav } = useApp()
  const [updates, showUpdates] = useState(false)
  const [guest, openGoals] = useState(window.location.hash === '#vault-goals')
  return (
    <div className="vaultPage">
      <Title page="vault" description={s.profile && !s.cached ? '点选看详情，拖放可转移' : undefined}>
        <button className="btn" aria-expanded={updates} onClick={() => showUpdates(!updates)}>
          <ListRestart size={16} />
          清单更新
        </button>
        {!s.profile && (
          <button className="btn" aria-expanded={guest} onClick={() => openGoals(!guest)}>
            目标武器
          </button>
        )}
        {s.signed && (
          <button className="btn" onClick={() => void run('refresh')} disabled={s.busy}>
            <RefreshCw className={s.busy ? 'spin' : ''} size={16} />
            {s.busy ? '同步中' : '同步库存'}
          </button>
        )}
      </Title>
      {updates && (
        <RollUpdates
          info={s.profile?.wishlist}
          refresh={s.signed && !s.busy && !s.cached ? () => void run('refresh') : undefined}
        />
      )}
      {s.cached && (
        <p role="status" className="warn">
          只读快照 · {s.updated ? new Date(s.updated).toLocaleString('zh-CN') : '同步时间未知'} ·
          已停用游戏内操作。
          {!s.signed && (
            <button className="link" onClick={() => nav('guardian')}>
              重新连接
            </button>
          )}
        </p>
      )}
      {s.error && (
        <p className="warn" role="alert">
          {s.error}
        </p>
      )}
      {!s.profile && guest && <GoalPanel />}
      {(s.signed || s.cached) && s.profile ? (
        <VaultBoard
          key={s.selected}
          profile={s.profile}
          disabled={!!s.error || !!s.cached || !s.signed || s.busy}
        />
      ) : (
        <section className="vaultGate">
          <Vault size={42} />
          <h2>{s.signed ? '等待角色资料' : '连接你的保险库'}</h2>
          <p>
            {s.signed
              ? '同步完成后会显示账号中可见的物品。'
              : '查看库存需要读取角色物品的权限。转移、穿戴或锁定装备还需额外授权，每次操作都会先请你确认。'}
          </p>
          <button className="primary" onClick={() => nav('guardian')}>
            前往我的守护者 <ArrowRight size={16} />
          </button>
        </section>
      )}
    </div>
  )
}

function ExtraFilters({
  items,
  destinations,
  extra,
  change,
  inventory,
  add,
}: {
  items: OwnedItem[]
  destinations: Destination[]
  extra: Extra
  change: (e: Extra) => void
  inventory: ReturnType<typeof inventoryIndex>
  add: (v: string) => void
}) {
  const unique = (key: 'type' | 'tier' | 'slot') =>
    Array.from(new Set(items.flatMap((i) => (i[key] ? [i[key]!] : [])))).sort((a, b) =>
      a.localeCompare(b, 'zh-CN'),
    )
  function field(name: keyof Extra, title: string, values: string[] | Record<string, string>) {
    const options = Array.isArray(values) ? values.map((v) => [v, v]) : Object.entries(values)
    return (
      <label>
        {title}
        <select
          aria-label={title}
          value={extra[name]}
          onChange={(e) => change({ ...extra, [name]: e.target.value })}
        >
          <option value="">全部</option>
          {options.map(([key, value]) => (
            <option key={key} value={key}>
              {value}
            </option>
          ))}
        </select>
      </label>
    )
  }
  return (
    <section className="vaultExtra" aria-label="进阶筛选">
      {field('owner', '所在位置', Object.fromEntries(destinations.map((d) => [d.id, d.name])))}
      {field('slot', '装备部位', unique('slot'))}
      {field('type', '物品类型', unique('type'))}
      {field('tier', '品质', unique('tier'))}
      {field('element', '伤害属性', ['动能', '电弧', '烈日', '虚空', '冰影', '缚丝'])}
      {field('ammo', '弹药种类', ['主要弹药', '特殊弹药', '重型弹药'])}
      {field('mode', '完整推荐玩法', { pve: 'PvE', pvp: 'PvP', any: '未分模式' })}
      {field('source', '完整推荐来源', { dim: 'DIM', aegis: 'Aegis' })}
      {field('mark', '本机标记', { ...markLabels, none: '未标记' })}
      <VaultPerks inventory={inventory} add={add} />
      <small>
        用空格叠加条件。perk: 查已选及可切换词条，active: 只查已选，available: 只查可切换，hash:
        指定版本编号。
      </small>
    </section>
  )
}

function VaultBoard({ profile: p, disabled }: { profile: Profile; disabled: boolean }) {
  const { atlas, toast, data, save } = useApp()
  const { state: s } = useContext(Connection)
  const [text, query] = useState('')
  const [category, choose] = useState('全部')
  const [filter, setFilter] = useState(filters[0])
  const [sort, order] = useState('光等优先')
  const [picked, pick] = useState('')
  const [rating, rate] = useState('')
  const [compared, compare] = useState('')
  const [dragging, drag] = useState<RowInfo>()
  const [over, hover] = useState('')
  const [pending, wait] = useState(false)
  const [advanced, expand] = useState(false)
  const [extra, setExtra] = useState(defaultExtra)
  const [batch, group] = useState(false)
  const [selection, select] = useState<Set<string>>(new Set())
  const [copied, setCopied] = useState('')
  const [pane, show] = useState(window.location.hash === '#vault-goals' ? 'goals' : '')
  const [goalVersion, targetWeapon] = useState<number>()
  const [proposed, propose] = useState<OwnedItem[]>()
  const [compareIds, showComparison] = useState<string[]>([])
  const comparison = compareIds.flatMap((id) =>
    p.items.filter((i) => i.instanceId === id && i.category === '武器'),
  )
  useEffect(() => {
    if (window.location.hash === '#vault-goals')
      window.history.replaceState(null, '', window.location.pathname + window.location.search)
  }, [])
  const [compareMany, openCompare] = useState(false)
  const [target, sendTo] = useState('vault')
  const [preview, plan] = useState<Planned>()
  const [batchReport, report] = useState('')
  const [lastWrite, awaitSync] = useState<string>()
  const extraCount = Object.values(extra).filter(Boolean).length
  const mark = useMemo(() => (item: OwnedItem) => data.vaultMarks?.[item.instanceId] || '', [data.vaultMarks])
  const dialog = useRef<HTMLDivElement>(null)
  const index = useMemo(() => inventoryIndex(p.items, atlas), [p.items, atlas])
  const q = useDeferredValue(text)
  const goals = useMemo(
    () =>
      new Set(
        p.items.filter((i) => data.vaultGoals?.some((g) => goalMatches(g, i))).map((i) => i.instanceId),
      ),
    [p.items, data.vaultGoals],
  )
  const inSet = useMemo(
    () =>
      new Set([
        ...(data.vaultSets || []).flatMap((v) => v.items.map((i) => i.instanceId)),
        ...(p.loadouts || []).flatMap((v) => v.itemIds || []),
      ]),
    [data.vaultSets, p.loadouts],
  )
  const protect = useMemo(
    () => (i: OwnedItem) => mark(i) || (goals.has(i.instanceId) || inSet.has(i.instanceId) ? 'reserved' : ''),
    [goals, inSet, mark],
  )
  const board = useMemo(
    () => findItems(index, q, category, filter, sort, rating, extra, mark, goals, inSet),
    [index, q, category, filter, sort, rating, extra, mark, goals, inSet],
  )
  const visible = useMemo(
    () =>
      Array.from(board.values()).flatMap((g) =>
        Array.from(g.values())
          .flat()
          .map((v) => v.record),
      ),
    [board],
  )
  const markable = visible.filter(gear)
  const checked = markable.filter((i) => selection.has(i.instanceId))
  const weapons = checked.filter((i) => i.category === '武器')
  useEffect(() => {
    if (weapons.length < 2) openCompare(false)
  }, [weapons.length])
  const destinations: Destination[] = [
    { id: 'vault', name: '保险库' },
    ...p.characters.map((c) => ({
      id: c.id,
      name:
        c.role + (p.characters.some((d) => d.id !== c.id && d.role === c.role) ? ' · ' + c.id.slice(-4) : ''),
      character: c,
    })),
  ]
  const selected = index.rows.find((v) => v.entry.id === picked)
  const r = selected?.record
  const twins =
    selected && selected.record.category === '武器'
      ? index.rows
          .filter(
            (v) =>
              v !== selected &&
              v.record.category === '武器' &&
              v.record.location !== '账号物品' &&
              (v.record.hash === selected.record.hash || v.key === selected.key),
          )
          .sort((a, b) => Number(b.record.hash === r?.hash) - Number(a.record.hash === r?.hash))
      : []
  const copies = twins
    .map((v) => v.record)
    .filter((i) => i.hash === r?.hash)
    .sort((a, b) => Number(b.instanceId === r?.roll?.compareTo) - Number(a.instanceId === r?.roll?.compareTo))
  const twin =
    twins.find((t) => t.entry.id === compared) ||
    twins.find((t) => t.record.instanceId === r?.roll?.compareTo) ||
    twins[0]
  const stamp = s.updated ? new Date(s.updated).toLocaleTimeString('zh-CN') : ''
  const syncRequired = lastWrite != null && lastWrite === (s.updated || '')
  const blocked = pending || disabled || batch || syncRequired
  const sourceName = (item: OwnedItem) =>
    item.location === '仓库'
      ? '保险库'
      : (destinations.find((d) => d.id === item.characterId)?.name || '角色') + ' · ' + item.location
  function inspect(item: OwnedItem) {
    compare('')
    pick(index.byItem.get(item)?.entry.id || '')
    dialog.current?.scrollTo(0, 0)
  }
  async function updateMarks(items: OwnedItem[], value: string) {
    const next = { ...data.vaultMarks }
    for (const item of items) {
      const key = item.instanceId
      if (value) next[key] = value
      else delete next[key]
    }
    try {
      await save('vaultMarks', next)
      if (batch) select(new Set())
      toast('本机已' + (markLabels[value] || '清除标记') + ' · ' + items.length + ' 件')
    } catch {
      toast('未能保存本机标记，请稍后重试。')
    }
  }
  async function exportItems(items: OwnedItem[]) {
    const table = vaultTable(items, sourceName, mark, p.wishlist)
    try {
      await navigator.clipboard.writeText(table)
      setCopied('')
      toast('已复制 ' + items.length + ' 件物品，可粘贴至表格。')
    } catch {
      setCopied(table)
    }
  }
  useEffect(() => {
    if (!picked) return
    dialog.current?.focus()
    const close = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && dialog.current?.getClientRects().length) {
        pick('')
        e.stopPropagation()
      }
    }
    window.addEventListener('keydown', close, true)
    return () => window.removeEventListener('keydown', close, true)
  }, [picked])

  async function submit(item: OwnedItem, op: Operation, target?: string) {
    if (blocked) return
    wait(true)
    try {
      const reply = await rpc('equipment', {
        action: 'vault',
        arg: { op, source: location(item), location: item.location, instanceId: item.instanceId, target },
      })
      if (reply?.cancelled) return
      if (reply?.data) {
        toast('Bungie 已确认，正在同步库存。')
        if (op === 'move' || op === 'pull') pick('')
      } else toast(reply?.error || '没有收到结果，请先同步库存再核对。')
    } catch {
      toast('未能确认操作结果，请先同步库存。')
    } finally {
      wait(false)
    }
  }
  async function submitBatch(arg: ReturnType<typeof planBatch>['arg']) {
    if (!preview || disabled || syncRequired || pending || !arg.items.length) return
    wait(true)
    try {
      const reply = await rpc('equipment', { action: 'vaultBatch', arg })
      if (reply?.cancelled) return
      report(
        reply?.data
          ? 'Bungie 已确认 ' + arg.items.length + ' 件物品。'
          : reply?.error || '未能确认操作结果，请同步库存后核对。',
      )
      plan(undefined)
      select(new Set())
      awaitSync(s.updated || '')
    } catch {
      report('未收到结果，请同步库存后核对。不会自动重新提交。')
      plan(undefined)
      awaitSync(s.updated || '')
    } finally {
      wait(false)
    }
  }
  const endDrag = () => {
    drag(undefined)
    hover('')
  }
  const rank = (title: string) =>
    title === '邮政' ? -1 : slotOrder.includes(title) ? slotOrder.indexOf(title) : slotOrder.length
  return (
    <>
      {p.inventoryWarning && <p className="warn">{p.inventoryWarning}</p>}
      {p.wishlistError && (
        <p className="warn" role="alert">
          {p.wishlistError}
        </p>
      )}
      <div className="vaultTools">
        <div className="input">
          <Search size={16} />
          <input
            aria-label="搜索库存"
            value={text}
            placeholder="武器、Perk 或阶级（如 T5）"
            onChange={(e) => query(e.target.value)}
          />
          {text && (
            <button aria-label="清空库存搜索" onClick={() => query('')}>
              <X size={14} />
            </button>
          )}
        </div>
        <div className="chips">
          {['全部', '武器', '装备', '其他', '邮政'].map((c) => (
            <button
              key={c}
              aria-pressed={category === c}
              className={category === c ? 'active' : ''}
              onClick={() => {
                choose(c)
                if (!['武器', '全部'].includes(c)) rate('')
              }}
            >
              {c === '装备' ? '护甲' : c}
            </button>
          ))}
        </div>
        <select aria-label="库存状态" value={filter} onChange={(e) => setFilter(e.target.value)}>
          {filters.map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
        <select aria-label="库存排序" value={sort} onChange={(e) => order(e.target.value)}>
          {['光等优先', '按名称', '异域优先', '推荐优先', '星标优先'].map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
      </div>
      <div className="vaultTips">
        <button
          aria-expanded={advanced}
          onClick={() => {
            expand(!advanced)
            show('')
          }}
        >
          <SlidersHorizontal size={14} />
          进阶筛选{extraCount ? ' · ' + extraCount : ''}
        </button>
        <button
          aria-pressed={batch}
          onClick={() => {
            group(!batch)
            expand(false)
            show('')
            select(new Set())
            setCopied('')
            endDrag()
          }}
        >
          <ListChecks size={14} />
          {batch ? '退出多选' : '批量管理'}
        </button>
        {(
          [
            ['smart', '智能收藏', Bookmark],
            ['space', '整理空间', PackageOpen],
            ['armor', '护甲优化', ShieldCheck],
            ['goals', '目标武器', Crosshair],
            ['sets', '我的套装', PackageCheck],
            ['compare', '同类比较', Layers],
          ] as const
        ).map(([key, label, Symbol]) => (
          <button
            key={key}
            aria-expanded={pane === key}
            onClick={() => {
              expand(false)
              propose(undefined)
              show(pane === key ? '' : key)
            }}
          >
            <Symbol size={14} />
            {label}
          </button>
        ))}
        <button
          aria-pressed={extra.mark === 'star'}
          onClick={() => setExtra({ ...extra, mark: extra.mark === 'star' ? '' : 'star' })}
        >
          <Star size={13} />
          星标
        </button>
        {['is:sameversion', 'is:pve', 'is:pvp', 't5'].map((t) => (
          <button
            key={t}
            aria-pressed={text.split(/\s+/).includes(t)}
            title={t === 'is:sameversion' ? '相同武器编号的副本' : t}
            onClick={() =>
              query((v) =>
                v.split(/\s+/).includes(t)
                  ? v
                      .split(/\s+/)
                      .filter((k) => k !== t)
                      .join(' ')
                  : (v + ' ' + t).trim(),
              )
            }
          >
            {{ 'is:sameversion': '同版副本', 'is:pve': 'PvE', 'is:pvp': 'PvP', t5: 'T5' }[t]}
          </button>
        ))}
        {(text || rating || filter !== filters[0] || category !== '全部' || extraCount > 0) && (
          <button
            className="lit"
            onClick={() => {
              query('')
              setFilter(filters[0])
              rate('')
              choose('全部')
              setExtra(defaultExtra)
            }}
          >
            清除筛选
          </button>
        )}
        <small className="vaultStamp">
          {visible.length} 件{stamp && !s.cached ? ' · 同步于 ' + stamp : ''}
        </small>
      </div>
      {advanced && (
        <ExtraFilters
          items={p.items}
          destinations={destinations}
          extra={extra}
          change={setExtra}
          inventory={index}
          add={(word) => query((old) => (old.trim() + ' ' + word).trim())}
        />
      )}
      {pane === 'smart' && (
        <SmartVault
          view={{ text, category, filter, sort, rating, extra }}
          apply={(v) => {
            query(v.text)
            choose(v.category)
            setFilter(v.filter)
            rate(v.rating)
            order(v.sort)
            setExtra(v.extra)
            select(new Set())
          }}
        />
      )}
      {pane === 'space' && (
        <SpacePanel
          profile={p}
          locations={destinations}
          mark={protect}
          start={(items, target) => plan({ items, profile: p, target, op: 'move' })}
        />
      )}
      {pane === 'armor' && (
        <ArmorPanel
          profile={p}
          inventory={index}
          inspect={inspect}
          place={sourceName}
          draft={(items) => {
            propose(items)
            show('sets')
          }}
        />
      )}
      {pane === 'goals' && (
        <GoalPanel key={goalVersion || 'all'} profile={p} inspect={inspect} preset={goalVersion} />
      )}
      {pane === 'sets' && (
        <SetPanel
          key={p.characterId}
          proposed={proposed}
          profile={p}
          place={sourceName}
          inspect={inspect}
          blocked={blocked}
          wait={wait}
          after={(message) => {
            report(message)
            awaitSync(s.updated || '')
          }}
        />
      )}
      {pane === 'compare' && (
        <ComparePanel
          profile={p}
          place={sourceName}
          inspect={inspect}
          compare={(items) => showComparison(items.map((i) => i.instanceId))}
        />
      )}
      {comparison.length >= 2 && (
        <GearCompare
          items={comparison}
          inventory={index}
          place={sourceName}
          close={() => showComparison([])}
        />
      )}
      {(batchReport || syncRequired) && (
        <div className="vpNotice" role="status">
          {batchReport}
          {syncRequired && '等待库存同步后可继续操作。'}
          {!syncRequired && (
            <button className="icon" aria-label="收起操作结果" onClick={() => report('')}>
              <X size={14} />
            </button>
          )}
        </div>
      )}
      {batch && (
        <section className="vaultBatch" aria-label="库存批量管理">
          <div>
            <strong>
              已选 {checked.length} / {markable.length}
            </strong>
            <button
              disabled={!markable.length}
              onClick={() =>
                select(
                  checked.length === markable.length ? new Set() : new Set(markable.map((i) => i.instanceId)),
                )
              }
            >
              {checked.length && checked.length === markable.length ? '取消全选' : '全选可标记物品'}
            </button>
            <button disabled={!checked.length} onClick={() => void updateMarks(checked, 'star')}>
              <Star size={14} />
              星标
            </button>
            <button disabled={!checked.length} onClick={() => void updateMarks(checked, 'later')}>
              <Clock3 size={14} />
              稍后检查
            </button>
            <button disabled={!checked.length} onClick={() => void updateMarks(checked, '')}>
              清除标记
            </button>
            <button disabled={weapons.length < 2 || q !== text} onClick={() => openCompare(true)}>
              <Columns3 size={14} />
              对比武器 · {weapons.length}
            </button>
            <button
              disabled={!visible.length || q !== text}
              onClick={() => void exportItems(checked.length ? checked : visible)}
            >
              <ClipboardCopy size={14} />
              {checked.length ? '复制已选表格' : '复制筛选结果'} · {checked.length || visible.length}
            </button>
          </div>
          {!s.cached && (
            <div className="vpActions">
              <button
                disabled={!checked.length || pending || q !== text}
                onClick={() => plan({ items: checked, profile: p, op: 'lock', target: '' })}
              >
                <LockKeyhole size={14} />
                批量锁定
              </button>
              <button
                disabled={!checked.length || pending || q !== text}
                onClick={() => plan({ items: checked, profile: p, op: 'unlock', target: '' })}
              >
                <Unlock size={14} />
                批量解锁
              </button>
              <select aria-label="批量转移目的地" value={target} onChange={(e) => sendTo(e.target.value)}>
                {destinations.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
              <button
                disabled={!checked.length || pending || q !== text}
                onClick={() => plan({ items: checked, profile: p, op: 'move', target })}
              >
                <ArrowRightLeft size={14} />
                预览转移
              </button>
            </div>
          )}
          <small>
            仅处理筛选中可见的物品。星标与稍后检查保存在本机。锁定、解锁和转移需要预览并确认后执行。
          </small>
          {copied && (
            <label>
              剪贴板不可用，请手动复制下方表格。
              <textarea readOnly aria-label="物品表格" onFocus={(e) => e.target.select()} value={copied} />
            </label>
          )}
        </section>
      )}
      {preview && (
        <BatchPreview
          preview={preview}
          live={p}
          locations={destinations}
          place={sourceName}
          close={() => plan(undefined)}
          busy={pending}
          disabled={disabled || syncRequired}
          send={(arg) => void submitBatch(arg)}
        />
      )}
      {compareMany && weapons.length >= 2 && (
        <GearCompare items={weapons} inventory={index} place={sourceName} close={() => openCompare(false)} />
      )}
      {['全部', '武器'].includes(category) && <RollBar profile={p} active={rating} select={rate} />}
      <div
        className="vaultBoard"
        style={{
          gridTemplateColumns:
            'minmax(0,' +
            (p.characters.length > 1 ? '1.8fr' : '1.55fr') +
            ') repeat(' +
            p.characters.length +
            ', minmax(0,1fr))',
        }}
      >
        {destinations.map(({ id, name, character: c }) => {
          const groups = board.get(id)
          const total = Array.from(groups?.values() || []).reduce((n, rows) => n + rows.length, 0)
          const target = !blocked && !!dragging && location(dragging.record) !== id && p.vaultUsed != null
          return (
            <section
              key={id}
              aria-label={name}
              className={
                'vaultLane' +
                (!c ? ' storage' : '') +
                (target ? ' canDrop' : '') +
                (over === id ? ' dropping' : '')
              }
              onDragOver={(e) => {
                if (target) {
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                  hover(id)
                }
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null) && over === id) hover('')
              }}
              onDrop={(e) => {
                e.preventDefault()
                endDrag()
                if (target && dragging) void submit(dragging.record, 'move', id)
              }}
            >
              <div className="vaultHeading">
                {c?.emblem ? <img alt="" src={c.emblem} /> : c ? <ShieldCheck /> : <Vault />}
                <div className="grow">
                  <strong>
                    {name}
                    {c && <span> ✦ {c.light}</span>}
                  </strong>
                  <small>
                    {c
                      ? c.race + (p.characterId === id ? ' · 当前角色' : '')
                      : p.vaultUsed == null
                        ? '未读取到保险库'
                        : p.vaultUsed + (p.vaultCapacity ? ' / ' + p.vaultCapacity : '') + ' 格已用'}
                  </small>
                </div>
                <small>{target ? '释放以转移' : total + ' 件'}</small>
              </div>
              {!c && p.vaultCapacity != null && p.vaultUsed != null && (
                <progress value={p.vaultUsed} max={p.vaultCapacity} aria-label="保险库容量" />
              )}
              <div className="vaultScroll">
                {!total && (
                  <small>
                    {!c && p.vaultUsed == null ? '请检查授权和同步状态。' : '没有匹配的可见物品。'}
                  </small>
                )}
                {Array.from(groups || [])
                  .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b, 'zh-CN'))
                  .map(([slot, rows]) => {
                    const capacity = c && slotOrder.includes(slot) && rows[0].record.slotCapacity
                    const used =
                      capacity &&
                      p.items.filter(
                        (item) =>
                          item.characterId === id &&
                          item.slot === slot &&
                          ['背包', '已装备'].includes(item.location),
                      ).length
                    return (
                      <details key={slot} open>
                        <summary>
                          <ChevronDown size={14} />
                          {slot}
                          <small>{capacity ? used + ' / ' + capacity : rows.length}</small>
                        </summary>
                        <div className="vaultGrid">
                          {rows.map((v) => {
                            const i = v.record
                            const canDrag = !blocked && movable(i) && p.vaultUsed != null
                            const Mark = mark(i) === 'star' ? Star : mark(i) === 'later' ? Clock3 : null
                            const selectedForBatch = batch && selection.has(i.instanceId)
                            return (
                              <button
                                key={v.entry.id}
                                className={
                                  'vaultTile' +
                                  (i.equipped ? ' worn' : '') +
                                  (i.tier === '异域' ? ' exotic' : '')
                                }
                                aria-label={[
                                  i.name,
                                  i.gearTier == null ? '' : 'T' + i.gearTier,
                                  sourceName(i),
                                  markLabels[mark(i)],
                                  rollLabel(i.roll),
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                                aria-pressed={batch ? selectedForBatch : undefined}
                                disabled={batch && !gear(i)}
                                title={[
                                  i.name,
                                  markLabels[mark(i)],
                                  rollLabel(i.roll),
                                  i.type,
                                  i.gearTier == null ? '' : '武器与装备阶级 T' + i.gearTier,
                                  i.light ? '光等 ' + i.light : '',
                                  ...i.perks,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                                draggable={canDrag}
                                onDragStart={(e) => {
                                  if (!canDrag) {
                                    e.preventDefault()
                                    return
                                  }
                                  e.dataTransfer.effectAllowed = 'move'
                                  e.dataTransfer.setData('application/x-orbit-item', 'move')
                                  drag(v)
                                }}
                                onDragEnd={endDrag}
                                onClick={() => {
                                  if (!batch) return inspect(i)
                                  select((previous) => {
                                    const next = new Set(previous)
                                    if (next.has(i.instanceId)) next.delete(i.instanceId)
                                    else next.add(i.instanceId)
                                    return next
                                  })
                                }}
                              >
                                <Icon item={v.entry} />
                                <RollBadge roll={i.roll} comparing={rating === 'compare'} />
                                {i.locked && <LockKeyhole className="vtLock" size={14} />}
                                {i.equipped && <Check className="vtEquipped" size={15} />}
                                {selectedForBatch ? (
                                  <CircleCheckBig className="vtMark vtPicked" size={18} />
                                ) : (
                                  Mark && <Mark className={'vtMark vt-' + mark(i)} size={16} />
                                )}
                                {(i.light != null || i.quantity > 1) && (
                                  <span>{i.light ?? '×' + i.quantity}</span>
                                )}
                                <small>
                                  {i.gearTier != null && (
                                    <b className={'gearMini level' + i.gearTier}>T{i.gearTier}</b>
                                  )}
                                  {i.name}
                                </small>
                              </button>
                            )
                          })}
                        </div>
                      </details>
                    )
                  })}
              </div>
            </section>
          )
        })}
      </div>
      <small className="vaultInfo">
        <ArrowRightLeft size={14} />
        {disabled
          ? '当前只能查看和在本机标记。'
          : batch
            ? '退出多选后可查看单件详情与拖动转移。'
            : '仅可转移未穿戴的单件武器和护甲。跨角色时经由保险库。'}
      </small>
      {r && selected && (
        <div
          className="shade vaultShade"
          onClick={(e) => {
            if (e.target === e.currentTarget) pick('')
          }}
        >
          <div
            className="modal guard gd-inspect vaultInspect"
            ref={dialog}
            role="dialog"
            aria-modal="true"
            aria-label="物品详情"
            tabIndex={-1}
          >
            <button className="icon vaultClose" aria-label="关闭详情" onClick={() => pick('')}>
              <X size={18} />
            </button>
            <CopyContext.Provider value={{ copies, location: sourceName, open: inspect }}>
              <Inspection
                key={picked}
                selected={selected}
                inventory={index}
                twins={twins}
                twin={twin}
                compare={compare}
                location={sourceName}
                wishlist={p.wishlist}
                controls={
                  gear(r) ? (
                    <div className="vaultActions">
                      <div className="vaultPersonal">
                        {r.category === '武器' && (
                          <button
                            onClick={() => {
                              targetWeapon(r.hash)
                              pick('')
                              show('goals')
                              expand(false)
                              requestAnimationFrame(() =>
                                document.querySelector('.vjBox')?.scrollIntoView({ block: 'start' }),
                              )
                            }}
                          >
                            <Crosshair size={14} />
                            追踪此版本
                          </button>
                        )}
                        <small>本机标记</small>
                        {goals.has(r.instanceId) && <small>达成目标</small>}
                        {inSet.has(r.instanceId) && <small>套装使用中</small>}
                        <button
                          aria-pressed={mark(r) === 'star'}
                          onClick={() => void updateMarks([r], mark(r) === 'star' ? '' : 'star')}
                        >
                          <Star size={14} />
                          星标
                        </button>
                        <button
                          aria-pressed={mark(r) === 'later'}
                          onClick={() => void updateMarks([r], mark(r) === 'later' ? '' : 'later')}
                        >
                          <Clock3 size={14} />
                          稍后检查
                        </button>
                      </div>
                      {s.cached ? (
                        <small>离线快照 · 游戏操作已停用</small>
                      ) : (
                        <>
                          <div>
                            {movable(r) &&
                              p.vaultUsed != null &&
                              destinations
                                .filter((d) => d.id !== location(r))
                                .map((d) => (
                                  <button
                                    className="btn"
                                    key={d.id}
                                    disabled={blocked}
                                    onClick={() => void submit(r, 'move', d.id)}
                                  >
                                    <ArrowRightLeft size={14} />
                                    {d.id === 'vault' ? '存入保险库' : '转到' + d.name}
                                  </button>
                                ))}
                            {r.location === '背包' && r.canEquip !== false && (
                              <button
                                disabled={blocked}
                                className="btn"
                                onClick={() => void submit(r, 'equip')}
                              >
                                穿戴
                              </button>
                            )}
                            {r.location === '邮政' ? (
                              <button
                                disabled={blocked}
                                className="btn"
                                onClick={() => void submit(r, 'pull')}
                              >
                                从邮政领取
                              </button>
                            ) : (
                              r.lockable && (
                                <button
                                  disabled={blocked}
                                  className="btn"
                                  onClick={() => void submit(r, r.locked ? 'unlock' : 'lock')}
                                >
                                  {r.locked ? '解除锁定' : '锁定物品'}
                                </button>
                              )
                            )}
                          </div>
                          {r.equipped ? (
                            <small>正在穿戴，换上同部位的其他装备后才能转移。</small>
                          ) : (
                            r.location !== '邮政' && !movable(r) && <small>此物品当前无法转移。</small>
                          )}
                          <small>
                            {pending
                              ? '等待确认或 Bungie 返回结果…'
                              : '操作需要 MoveEquipDestinyItems 权限，提交前会再次确认。'}
                          </small>
                        </>
                      )}
                    </div>
                  ) : (
                    <small>此类物品仅供查看。</small>
                  )
                }
              />
            </CopyContext.Provider>
          </div>
        </div>
      )}
    </>
  )
}

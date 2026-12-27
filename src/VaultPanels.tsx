import { useState, useEffect, useRef, useMemo, type ReactNode } from 'react'
import {
  ArrowRight,
  Check,
  X,
  BookmarkPlus,
  Trash2,
  ShieldCheck,
  Crosshair,
  ChevronRight,
  ArrowRightLeft,
  Minus,
  Plus,
} from 'lucide-react'
import { Icon, useApp } from './ui'
import type { Profile, OwnedItem } from './guardianTypes'
import { defaultExtra, type Extra, rollLabel } from './vaultRules'
import type { Inventory } from './guardianRules'
import { armorStats, optimizeArmor, usableArmor } from './vaultArmor'
import { batchLabels, type BatchAction, organize, planBatch, sockets, packUsage } from './vaultPlanning'
import './vaultPanels.css'

type Picker = (item: OwnedItem) => void
type View = { text: string; category: string; filter: string; sort: string; rating: string; extra: Extra }
type Destinations = { id: string; name: string }[]
const viewDefault: View = {
  text: '',
  category: '全部',
  filter: '全部状态',
  sort: '光等优先',
  rating: '',
  extra: defaultExtra,
}
const guides = [
  ['未锁定推荐', 'is:wishlist is:unlocked'],
  ['同版待比较', 'is:compare'],
  ['推荐可切换', 'is:switch'],
  ['已穿戴异域', 'is:equipped 异域'],
  ['稍后检查', 'is:later'],
]
function parseView(raw: string): View | undefined {
  try {
    const v = JSON.parse(raw)
    if (
      !v ||
      !v.extra ||
      Object.entries(viewDefault).some(([k, x]) => typeof x !== typeof v[k]) ||
      Object.keys(defaultExtra).some((k) => typeof v.extra[k] !== 'string')
    )
      return
    return v
  } catch {
    return
  }
}
export function SmartVault({ view, apply }: { view: View; apply: (v: View) => void }) {
  const { data, save, toast } = useApp()
  const [name, setName] = useState('')
  const [deleting, ask] = useState('')
  const [busy, wait] = useState(false)
  const views = data.vaultViews || {}
  const key = name.trim()
  const serialized = JSON.stringify(view)
  async function commit(remove?: string) {
    if (busy) return
    const next = { ...views }
    if (remove) delete next[remove]
    else if (key && !Object.hasOwn(views, key) && key !== '__proto__') next[key] = serialized
    else return toast('请输入一个新的收藏名')
    wait(true)
    try {
      await save('vaultViews', next)
      setName('')
      ask('')
      toast(remove ? '已移除收藏' : '本账号已保存筛选条件')
    } catch {
      toast('无法保存收藏，请稍后重试')
    } finally {
      wait(false)
    }
  }
  return (
    <section className="vpPanel vpSmart" aria-label="智能收藏">
      <div className="vpLine">
        <strong>智能收藏</strong>
        <small>按最新库存重新计算</small>
        <div className="grow" />
        <input
          maxLength={24}
          aria-label="筛选收藏名"
          placeholder="给当前筛选起个名字"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) void commit()
          }}
        />
        <button className="btn" disabled={busy || !key} onClick={() => void commit()}>
          <BookmarkPlus size={14} />
          收藏筛选
        </button>
      </div>
      <div className="vpLine vpTags">
        {guides.map(([label, text]) => (
          <button
            key={label}
            aria-pressed={view.text === text}
            onClick={() => apply({ ...viewDefault, text })}
          >
            {label}
          </button>
        ))}
        {Object.entries(views).map(([k, raw]) => {
          const saved = parseView(raw)
          return (
            <span key={k}>
              <button
                title={saved?.text || k}
                disabled={!saved}
                aria-pressed={serialized === raw}
                onClick={() => saved && apply(saved)}
              >
                {k}
              </button>
              <button aria-label={'移除收藏 ' + k} disabled={busy} onClick={() => ask(k)}>
                <X size={12} />
              </button>
            </span>
          )
        })}
      </div>
      {deleting && (
        <div className="vpLine">
          移除「{deleting}」？
          <button className="btn" disabled={busy} onClick={() => void commit(deleting)}>
            <Trash2 size={14} />
            移除
          </button>
          <button className="btn" onClick={() => ask('')}>
            取消
          </button>
        </div>
      )}
    </section>
  )
}

export function VaultPerks({ inventory, add }: { inventory: Inventory; add: (v: string) => void }) {
  const [scope, filter] = useState('perk')
  const [term, query] = useState('')
  const [options, choose] = useState<string[]>([])
  const names = useMemo(() => {
    const labels = new Set<string>()
    for (const { record: i } of inventory.rows) {
      if (i.category !== '武器') continue
      for (const group of sockets(i))
        for (const p of group.plugs) {
          if (
            scope === 'perk' ||
            (scope === 'enhanced' ? p.kind.startsWith('强化') : p.active === (scope === 'active'))
          )
            labels.add(p.name)
        }
      if (scope === 'active' || scope === 'perk') for (const name of i.perks) labels.add(name)
    }
    return [...labels].sort((a, b) => a.localeCompare(b, 'zh-CN'))
  }, [inventory, scope])
  const value = term.trim().replace(/\s/g, '')
  const terms = [...new Set([...options, value].filter(Boolean))]
  function append() {
    if (!terms.length) return
    add(scope + ':' + terms.join('|'))
    choose([])
    query('')
  }
  return (
    <div className="vpPerks">
      <div className="vpLine">
        <b>Perk 组合</b>
        <select
          aria-label="词条范围"
          value={scope}
          onChange={(e) => {
            filter(e.target.value)
            choose([])
            query('')
          }}
        >
          <option value="perk">所有可用</option>
          <option value="active">当前已选</option>
          <option value="available">仅备选</option>
          <option value="enhanced">仅强化</option>
        </select>
        {options.map((v) => (
          <button className="btn" key={v} onClick={() => choose(options.filter((o) => o !== v))}>
            {v}
            <X size={11} />
          </button>
        ))}
        <input
          aria-label="组合词条"
          list="vaultPerks"
          value={term}
          onChange={(e) => query(e.target.value)}
          placeholder={options.length ? '或另一项' : '选择或输入词条'}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) append()
          }}
        />
        <datalist id="vaultPerks">
          {names.map((n) => (
            <option value={n} key={n} />
          ))}
        </datalist>
        <button
          className="btn"
          disabled={!value}
          onClick={() => {
            choose(terms)
            query('')
          }}
        >
          或
        </button>
        <button className="btn" disabled={!terms.length} onClick={append}>
          <Plus size={13} />
          加入条件
        </button>
      </div>
      <small>同一条件多选一项。再次加入条件要求不同插槽同时满足，点搜索栏可直接编辑。</small>
    </div>
  )
}

type InventoryProps = {
  profile: Profile
  inventory: Inventory
  inspect: Picker
  place: (r: OwnedItem) => string
}
export function ArmorPanel({
  profile,
  inventory,
  inspect,
  place,
  draft,
}: InventoryProps & { draft: (items: OwnedItem[]) => void }) {
  const [goals, setGoals] = useState<Record<string, number>>({})
  const [exotic, pin] = useState('')
  const [search, setSearch] = useState<{ goals: Record<string, number>; exotic: string }>()
  const [result, display] = useState<ReturnType<typeof optimizeArmor>>()
  const eligible = useMemo(() => usableArmor(profile), [profile])
  const current = eligible.filter((i) => i.equipped)
  const role = profile.characters.find((c) => c.id === profile.characterId)?.role
  const active = Object.values(goals).some(Boolean)
  useEffect(() => {
    display(undefined)
    if (!search) return
    const task = window.setTimeout(() => display(optimizeArmor(profile, search.goals, search.exotic)), 40)
    return () => clearTimeout(task)
  }, [search, profile.items, profile.characterId])
  return (
    <section className="vpPanel vpArmor" aria-label="多属性护甲推荐">
      <div className="vpLine">
        <ShieldCheck size={17} />
        <strong>{role} · 护甲目标</strong>
        <small>本角色与保险库 · {eligible.length} 件可计算</small>
        <div className="grow" />
        <select
          aria-label="固定异域护甲"
          value={exotic}
          onChange={(e) => {
            pin(e.target.value)
            setSearch(undefined)
          }}
        >
          <option value="">不限异域 · 最多一件</option>
          {eligible
            .filter((i) => i.tier === '异域')
            .map((i) => (
              <option value={i.instanceId} key={i.instanceId}>
                {i.name} · {place(i)} · {i.instanceId.slice(-4)}
              </option>
            ))}
        </select>
        <button
          className="btn"
          onClick={() => {
            setGoals({})
            pin('')
            setSearch(undefined)
          }}
        >
          重置
        </button>
      </div>
      <div className="vpGoals">
        {armorStats.map((k, n) => {
          const values = current.map((i) => i.stats[k]).filter(Number.isFinite)
          const value = values.length ? values.reduce((a, b) => a + b, 0) : null
          const total = result?.items.length ? result.totals[n] : null
          const gap = total != null ? (goals[k] || 0) - total : 0
          return (
            <label key={k}>
              {k}
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={200}
                aria-label={k + '最低点数'}
                value={goals[k] || ''}
                placeholder="不限"
                onChange={(e) => {
                  setGoals({
                    ...goals,
                    [k]: Math.max(0, Math.min(200, Math.trunc(Number(e.target.value) || 0))),
                  })
                  setSearch(undefined)
                }}
              />
              <small>
                现有 {value ?? '—'}
                {total != null && (
                  <span className={gap > 0 ? 'vpWarn' : 'vpGood'}>
                    {' '}
                    → {total}
                    {gap > 0 ? ' 缺 ' + gap : total > 200 ? ' 溢出 ' + (total - 200) : ''}
                  </span>
                )}
              </small>
            </label>
          )
        })}
      </div>
      <div className="vpLine">
        <small>
          填入目标值 1–200。按总缺口最小优先，再比较未达标项数、总点数和更换件数。只计可读护甲属性。
        </small>
        <div className="grow" />
        <button
          className="primary"
          disabled={!active || (!!search && !result)}
          onClick={() => setSearch({ goals, exotic })}
        >
          <Crosshair size={14} />
          {search && !result ? '搭配中…' : '计算推荐'}
        </button>
      </div>
      {result &&
        !!search &&
        result.items.every((i) => inventory.byItem.has(i)) &&
        (result.items.length === 5 ? (
          <div className="vpAnswer">
            <div className="vpLine">
              <strong>
                {result.totals.every((v, n) => v >= (goals[armorStats[n]] || 0))
                  ? '已满足目标'
                  : '可用组合仍有缺口'}
              </strong>
              <small>
                {result.trimmed ? '候选量大，使用近似搜索。' : '已核对可用候选中的最优解。'}
                点击查看物品，请自行核对分支与穿戴条件。不会更换游戏装备。
              </small>
              <button className="btn" onClick={() => draft(result.items)}>
                带入套装预览
              </button>
            </div>
            <div className="vpPicks">
              {result.items.map((i) => (
                <button key={i.instanceId} onClick={() => inspect(i)}>
                  <Icon item={inventory.byItem.get(i)!.entry} />
                  <span>
                    <b>{i.name}</b>
                    <small>{place(i)}</small>
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <p className="vpWarn" role="status">
            {result.missing.length
              ? '缺少可用护甲或属性 · ' + result.missing.join('、')
              : '无法同时满足部位与异域限制，请调整条件。'}
          </p>
        ))}
    </section>
  )
}

export function SpacePanel({
  profile: p,
  locations,
  mark,
  start,
}: {
  profile: Profile
  locations: Destinations
  mark: (i: OwnedItem) => string
  start: (rows: OwnedItem[], target: string) => void
}) {
  const [source, from] = useState(p.characterId)
  const [to, choose] = useState(p.characterId)
  const [reserve, want] = useState(2)
  const vault = source === 'vault'
  const target = vault ? to : 'vault'
  const result = useMemo(() => organize(p, source, target, reserve, mark), [p, source, target, reserve, mark])
  const slots = [
    ...new Set(
      p.items
        .filter(
          (i) =>
            i.characterId === source &&
            ['已装备', '背包'].includes(i.location) &&
            ['武器', '装备'].includes(i.category) &&
            i.slotCapacity &&
            i.slot,
        )
        .map((i) => i.slot),
    ),
  ]
  const known = p.vaultCapacity != null && p.vaultUsed != null && (vault || slots.length > 0)
  return (
    <section className="vpPanel vpSpace" aria-label="空间整理">
      <div className="vpLine">
        <strong>腾出空间</strong>
        <select
          aria-label="整理区域"
          value={source}
          onChange={(e) => {
            from(e.target.value)
            want(2)
          }}
        >
          {locations.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <ArrowRight size={14} />
        {vault ? (
          <select aria-label="接收角色" value={to} onChange={(e) => choose(e.target.value)}>
            {locations.slice(1).map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        ) : (
          <span>保险库</span>
        )}
        <div className="grow" />
        <span>{vault ? '保险库' : '每个部位'}预留</span>
        <button className="btn" title="减少预留" disabled={reserve === 1} onClick={() => want(reserve - 1)}>
          <Minus size={12} />
        </button>
        <b>{reserve} 格</b>
        <button
          className="btn"
          title="增加预留"
          disabled={
            reserve >=
            (vault
              ? Math.max(1, p.vaultCapacity || 1)
              : Math.max(1, ...slots.map((slot) => (packUsage(p, source, slot).capacity || 1) - 1)))
          }
          onClick={() => want(reserve + 1)}
        >
          <Plus size={12} />
        </button>
      </div>
      {known && (
        <div className="vpCapacity">
          {(vault ? ['保险库'] : slots).map((k) => {
            const { count, capacity } = vault
              ? { count: p.vaultUsed!, capacity: p.vaultCapacity! }
              : packUsage(p, source, k)
            const gap = Math.max(0, count + reserve - capacity!)
            return (
              <div key={k}>
                <small>{k}</small>
                <progress max={capacity!} value={count} />
                <span className={gap ? 'vpWarn' : 'vpGood'}>
                  {count}/{capacity}
                  {gap ? ' · 需腾 ' + gap : ''}
                </span>
              </div>
            )
          })}
        </div>
      )}
      <div className="vpLine">
        <small>
          先移动低光等装备，跳过达成目标、本机与当前角色游戏套装、个人标记、锁定、异域、推荐、已强化、已塑形与大师杰作。仅生成转移清单。
        </small>
        <div className="grow" />
        <button
          className="btn"
          disabled={!known || !result.chosen.length}
          onClick={() => start(result.chosen, target)}
        >
          <ArrowRightLeft size={14} />
          {!known
            ? '容量信息不足'
            : !result.needed
              ? '已有足够空位'
              : result.chosen.length
                ? '预览整理 · ' + result.chosen.length + ' 件'
                : '无可用候选或目的地已满'}
        </button>
      </div>
      {known && result.needed > result.chosen.length && (
        <small className="vpWarn">
          按当前条件仍缺 {result.needed - result.chosen.length} 格，请手动选择其他物品或更换接收角色。
        </small>
      )}
    </section>
  )
}

function Sheet({
  name,
  busy = false,
  close,
  children,
}: {
  name: string
  busy?: boolean
  close: () => void
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const target = dialog.current!
    target.showModal()
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        if (!busy) close()
      }
    }
    window.addEventListener('keydown', escape, true)
    return () => {
      window.removeEventListener('keydown', escape, true)
      target.close()
    }
  }, [busy])
  return (
    <dialog ref={dialog} className="vpSheet" aria-label={name} onCancel={(e) => e.preventDefault()}>
      <div className="vpLine vpHeading">
        <strong>{name}</strong>
        <div className="grow" />
        <button className="icon" aria-label="关闭面板" disabled={busy} onClick={close}>
          <X size={16} />
        </button>
      </div>
      {children}
    </dialog>
  )
}

type Selection = { items: OwnedItem[]; op: BatchAction; target: string }
export type Planned = Selection & { profile: Profile }
export function BatchPreview({
  preview,
  live,
  locations,
  place,
  close,
  busy,
  disabled,
  send,
}: {
  preview: Planned
  live: Profile
  locations: Destinations
  place: (r: OwnedItem) => string
  close: () => void
  busy: boolean
  disabled: boolean
  send: (arg: ReturnType<typeof planBatch>['arg']) => void
}) {
  const { profile, items, op, target } = preview
  const [removed, skip] = useState(new Set<string>())
  const selected = items.filter((i) => !removed.has(i.instanceId))
  const plan = planBatch(profile, selected, op, target)
  const effective = new Set(plan.ready.map((i) => i.instanceId))
  const reasons = new Map(plan.skipped.map(({ item, reason }) => [item.instanceId, reason]))
  const current = new Map(live.items.map((i) => [i.instanceId, i]))
  const now = planBatch(
    live,
    selected.flatMap((i) => current.get(i.instanceId) || []),
    op,
    target,
  )
  const stale = JSON.stringify(plan.arg) !== JSON.stringify(now.arg)
  const destination = locations.find((d) => d.id === target)?.name
  return (
    <Sheet name="批量操作预览" close={close} busy={busy}>
      <div className="vpLine vpExplain">
        <b>
          {batchLabels[op]}
          {op === 'move' ? '到' + destination : ''} · {plan.ready.length} 件
        </b>
        <small>
          {plan.requests} 次请求 · {items.length - plan.ready.length} 件跳过
        </small>
        {op === 'move' && plan.free != null && (
          <small>
            保险库空位 {plan.free} → {plan.available} 格
          </small>
        )}
      </div>
      <div className="vpStack">
        {items.map((i) => {
          const ignore = removed.has(i.instanceId)
          const ok = effective.has(i.instanceId)
          return (
            <button
              key={i.instanceId}
              aria-pressed={ok}
              onClick={() => {
                const next = new Set(removed)
                if (ignore) next.delete(i.instanceId)
                else next.add(i.instanceId)
                skip(next)
              }}
              disabled={busy || (!ok && !ignore)}
            >
              <span className={'vpCheck ' + (ok ? 'on' : '')}>{ok && <Check size={14} />}</span>
              <span>
                <b>{i.name}</b>
                <small>
                  {place(i)} · 实例 {i.instanceId}
                </small>
              </span>
              <span className="grow" />
              <span className={ok ? 'vpGood' : ''}>
                {ignore ? '已排除' : ok ? batchLabels[op] : reasons.get(i.instanceId)}
              </span>
            </button>
          )
        })}
      </div>
      <div className="vpLine vpFinal">
        <small className={stale ? 'vpWarn' : ''}>
          {stale
            ? '库存已经变化，请关闭并重新预览。'
            : disabled
              ? '等待账号同步。离线时仅可预览。'
              : busy
                ? '等待确认与操作结果…'
                : '跳过项不提交。Windows 确认后逐项执行，遇错停止，已完成的操作会保留。'}
        </small>
        <div className="grow" />
        <button
          className="primary"
          disabled={stale || disabled || busy || !plan.ready.length}
          onClick={() => send(plan.arg)}
        >
          继续确认 <ChevronRight size={15} />
        </button>
      </div>
    </Sheet>
  )
}

export function GearCompare({
  items,
  place,
  close,
  inventory,
}: {
  items: OwnedItem[]
  place: (r: OwnedItem) => string
  close: () => void
  inventory: Inventory
}) {
  const [id, base] = useState(items[0].instanceId)
  const [diff, toggle] = useState(false)
  const lead = items.find((i) => i.instanceId === id) || items[0]
  const stats = [...new Set(items.flatMap((i) => Object.keys(i.stats)))].filter(
    (k) => !diff || items.some((i) => i.stats[k] !== lead.stats[k]),
  )
  const cols = items.map(sockets)
  const slots = [...new Set(cols.flatMap((col) => col.map((c) => c.slot)))].sort((a, b) => a - b)
  const distinct = new Set(items.map((i) => i.type)).size > 1
  return (
    <Sheet name={'武器对比 · ' + items.length + ' 件'} close={close}>
      <div className="vpLine vpExplain">
        <small>
          点击列头切换基准。差值按本次实际属性计算。{distinct ? '不同类型的属性量纲可能不同。' : ''}
        </small>
        <div className="grow" />
        <button className="btn" aria-pressed={diff} onClick={() => toggle(!diff)}>
          {diff ? '显示全部' : '仅看差异'}
        </button>
      </div>
      <div className="vpTable">
        <table>
          <thead>
            <tr>
              <th>对比基准</th>
              {items.map((i) => (
                <th key={i.instanceId}>
                  <button aria-pressed={i === lead} onClick={() => base(i.instanceId)}>
                    <Icon item={inventory.byItem.get(i)!.entry} />
                    <span>
                      <b>{i.name}</b>
                      <small>
                        {place(i)} · {i.instanceId.slice(-4)}
                      </small>
                    </span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th>阶级 / 光等</th>
              {items.map((i) => (
                <td key={i.instanceId}>
                  {i.gearTier != null ? 'T' + i.gearTier : '—'} / {i.light ?? '—'}
                </td>
              ))}
            </tr>
            <tr>
              <th>类型 / 伤害属性</th>
              {items.map((i) => (
                <td key={i.instanceId}>
                  {[
                    i.type,
                    ...i.tags.filter((t) => ['动能', '电弧', '烈日', '虚空', '冰影', '缚丝'].includes(t)),
                  ]
                    .filter(Boolean)
                    .join(' · ') || '—'}
                </td>
              ))}
            </tr>
            <tr>
              <th>完整组合适用玩法</th>
              {items.map((i) => (
                <td key={i.instanceId}>
                  {[
                    ...new Set(
                      i.roll?.examples
                        ?.filter((r) => r.level === 'god' || r.level === 'keep')
                        .map((r) => (r.mode === 'any' ? '通用' : r.mode === 'pve' ? 'PvE' : 'PvP')),
                    ),
                  ].join(' · ') || '—'}
                </td>
              ))}
            </tr>
            <tr>
              <th>社区评价</th>
              {items.map((i) => (
                <td key={i.instanceId}>{rollLabel(i.roll) || '—'}</td>
              ))}
            </tr>
            {stats.map((k) => (
              <tr key={k}>
                <th>{k}</th>
                {items.map((i) => {
                  const value = i.stats[k]
                  const delta =
                    i !== lead && value != null && lead.stats[k] != null ? value - lead.stats[k] : 0
                  return (
                    <td key={i.instanceId}>
                      {value ?? '—'}
                      {delta !== 0 && (
                        <span className="vpDelta">
                          {delta > 0 ? '+' : ''}
                          {delta}
                        </span>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
            {slots.map((slot) => {
              const cells = cols.map((col) => col.find((c) => c.slot === slot)?.plugs || [])
              if (
                diff &&
                new Set(cells.map((ps) => ps.map((p) => p.hash + '-' + p.active).join('/'))).size < 2
              )
                return null
              return (
                <tr key={slot}>
                  <th>插槽 {slot + 1}</th>
                  {cells.map((ps, n) => (
                    <td key={items[n].instanceId}>
                      {ps.length
                        ? ps.map((p) => (
                            <div key={p.hash} title={p.kind} className={p.active ? 'vpGood' : ''}>
                              {p.active ? '✓' : '○'} {p.name}
                              {p.kind.startsWith('强化') && <em>强化</em>}
                            </div>
                          ))
                        : '—'}
                    </td>
                  ))}
                </tr>
              )
            })}
            {cols.some((c) => !c.length) && (
              <tr>
                <th>生效效果</th>
                {items.map((i) => (
                  <td key={i.instanceId}>{i.perks.join(' / ') || '—'}</td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <small className="vpExplain">✓ 已选　○ 备选　— 未获取相应数据。不同版本的插槽顺序可能不同。</small>
    </Sheet>
  )
}

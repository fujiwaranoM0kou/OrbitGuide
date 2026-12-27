import { useMemo, useState } from 'react'
import { Crosshair, Check, Plus, MapPin, Trash2, Bookmark, PackageCheck, Layers } from 'lucide-react'
import { useApp, Icon } from './ui'
import type { VaultGoal, OwnedItem, Profile, VaultSet, VaultLoadItem, RollMode } from './guardianTypes'
import { usePools } from './PerkPools'
import { book, card } from './routeIndex'
import { origins, encounterName, encounterItem } from './fieldIndex'
import { gearInstance, locationKey } from './vaultPlanning'
import { goalMatches, gearSlots, captureItem, equipped, planSet } from './vaultProjectsLogic'
import { norm, rpc } from './core'
import { rollLabel, matchesRoll } from './vaultRules'
import './vaultProjects.css'

const key = () => Array.from(crypto.getRandomValues(new Uint32Array(3)), (x) => x.toString(36)).join('-')
const labels = { any: '不限玩法', pve: 'PvE', pvp: 'PvP' }
function Drops({ hash }: { hash: number }) {
  const { open } = useApp()
  const sources = origins.get(hash)
  if (!sources?.length) return <small>此版本暂无已核实的活动掉落记录。</small>
  return (
    <div className="vjLine">
      {sources.map(({ key, title, need }, n) => {
        const route = book[key]
        if (!route || !card[key]) return null
        return (
          <button key={n} className="link" onClick={() => open(encounterItem(key, title))}>
            <MapPin size={13} />
            {route.name} · {encounterName(key, title)}
            {need ? ' · ' + need : ''}
          </button>
        )
      })}
    </div>
  )
}
export function GoalPanel({
  profile,
  preset,
  inspect,
}: {
  profile?: Profile
  preset?: number
  inspect?: (i: OwnedItem) => void
}) {
  const { data, save, toast, atlas, open } = useApp()
  const goals = data.vaultGoals || []
  const pools = usePools(true)
  const [query, search] = useState('')
  const [hash, pick] = useState(preset)
  const [chosen, set] = useState<Record<number, number>>({})
  const [mode, play] = useState<RollMode>('any')
  const [filter, show] = useState(false)
  const weapons = useMemo(() => atlas.filter((t) => t.category === '武器'), [atlas])
  const results = useMemo(() => {
    if (!pools) return []
    const q = norm(query)
    return weapons.flatMap((item) => {
      const e = pools.items[item.id] || []
      const matches = [item.title, ...(item.aliases || [])].some((t) => norm(t).includes(q))
      return e.flatMap((v) => (matches || String(v.hash) === query.trim() ? [{ item, edition: v }] : []))
    })
  }, [pools, weapons, query])
  const current = results.find((v) => v.edition.hash === hash)
  const select = (value?: number) => {
    pick(value)
    set({})
  }
  const add = async () => {
    if (!current || !pools) return
    const entries = Object.values(chosen)
      .filter(Boolean)
      .map((h) => ({ hash: h, name: pools.plugs[h].name }))
    const goal: VaultGoal = {
      id: key(),
      hash: current.edition.hash,
      name: current.item.title,
      mode,
      perks: entries,
    }
    if (
      goals.some(
        (g) =>
          g.hash === goal.hash &&
          g.mode === goal.mode &&
          g.perks.length === entries.length &&
          entries.every((p) => g.perks.some((v) => v.hash === p.hash)),
      )
    )
      return toast('已追踪同一版本与组合')
    await save('vaultGoals', [goal, ...goals])
    toast('已加入目标武器')
  }
  const list = goals.map((g) => ({ g, owned: profile?.items.filter((i) => goalMatches(g, i)) || [] }))
  const complete = list.filter((v) => v.owned.length).length
  return (
    <section className="vjBox" aria-label="目标武器">
      <div className="vjLine">
        <Crosshair size={17} />
        <b>目标武器</b>
        <small>
          {profile ? '达成 ' + complete + ' / ' + goals.length : '当前仅保存本机目标，连接角色后核对库存'}
        </small>
        <span className="grow" />
        {profile && (
          <button className="btn" aria-pressed={filter} onClick={() => show(!filter)}>
            仅看待刷
          </button>
        )}
      </div>
      <div className="vjLine">
        <input
          aria-label="查找目标武器"
          value={query}
          onChange={(e) => {
            search(e.target.value)
            select()
          }}
          placeholder="武器名、别名或版本编号"
        />
        <select
          aria-label="选择武器版本"
          value={current?.edition.hash || ''}
          onChange={(e) => select(Number(e.target.value))}
        >
          <option value="">
            {pools === null
              ? '本机词条索引不可用'
              : !pools
                ? '正在载入版本…'
                : '选择武器版本 · ' + results.length}
          </option>
          {results.map((v) => (
            <option key={v.edition.hash} value={v.edition.hash}>
              {v.item.title} · #{v.edition.hash}
              {origins.has(v.edition.hash) ? ' · 有掉落' : ''}
            </option>
          ))}
        </select>
        <select aria-label="目标玩法" value={mode} onChange={(e) => play(e.target.value as RollMode)}>
          {Object.entries(labels).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      {!!hash && pools && !current && (
        <small>没有找到编号 #{hash} 对应的可选词条池。请查阅图鉴或改选其他版本。</small>
      )}
      {current && pools && (
        <>
          <div className="vjLine">
            <Icon item={current.item} />
            <button className="link" onClick={() => open(current.item, current.edition.hash)}>
              {current.item.title} · #{current.edition.hash}
            </button>
            <button className="primary" onClick={() => void add()}>
              <Plus size={14} />
              追踪此组合
            </button>
          </div>
          <div className="vjGrid">
            {current.edition.groups.map((id, n) => {
              const g = pools.groups[id]
              if (!['部件', '特性', '异域特性', '固有与原始'].includes(g.tab) || !g.base.length) return null
              return (
                <label key={n}>
                  {g.title}
                  <select
                    aria-label={'目标插槽 ' + (n + 1)}
                    value={chosen[n] || ''}
                    onChange={(e) => set({ ...chosen, [n]: Number(e.target.value) })}
                  >
                    <option value="">不限</option>
                    {g.base.map((h) => (
                      <option key={h} value={h}>
                        {pools.plugs[h]?.name || '#' + h}
                      </option>
                    ))}
                  </select>
                </label>
              )
            })}
          </div>
          <Drops hash={current.edition.hash} />
        </>
      )}
      <small>
        仅核对同编号的单把武器及不同插槽，包含可切换与已知强化等效词条。邮政不计入，插槽资料不全时结果可能偏少。玩法仅作个人标签，历史掉落不保证当前可刷。
      </small>
      {list
        .filter(({ owned }) => !filter || !owned.length)
        .map(({ g, owned }) => (
          <div key={g.id} className="vjEntry">
            <div className="vjLine">
              <strong>{g.name}</strong>
              <small>
                #{g.hash} · {labels[g.mode]}
              </small>
              <span className={owned.length ? 'vjDone' : ''}>
                {!profile ? '未核对' : owned.length ? '已达成 · ' + owned.length + ' 件' : '待刷'}
              </span>
              <span className="grow" />
              <button
                className="btn"
                onClick={() => {
                  search('')
                  select(g.hash)
                  play(g.mode)
                }}
              >
                另选组合
              </button>
              <button
                className="icon"
                aria-label={'取消目标 ' + g.name}
                onClick={() =>
                  void save(
                    'vaultGoals',
                    goals.filter((x) => x.id !== g.id),
                  )
                }
              >
                <Trash2 size={14} />
              </button>
            </div>
            <div className="vjLine">
              {g.perks.map((p) => (
                <span key={p.hash} className="vjPerk">
                  {p.name}
                </span>
              ))}
              {!g.perks.length && <small>不限词条</small>}
              {owned.map((i) => (
                <button key={i.instanceId} className="link" onClick={() => inspect?.(i)}>
                  <Check size={14} />
                  {i.location} · {i.instanceId.slice(-5)}
                </button>
              ))}
            </div>
            <Drops hash={g.hash} />
          </div>
        ))}
    </section>
  )
}

type Actions = { profile: Profile; inspect: (i: OwnedItem) => void; place: (i: OwnedItem) => string }
export function ComparePanel({
  profile: p,
  inspect,
  place,
  compare,
}: { compare: (items: OwnedItem[]) => void } & Actions) {
  const { data } = useApp()
  const [type, set] = useState('')
  const [mode, play] = useState<RollMode>('any')
  const [dupes, filter] = useState(true)
  const [q, change] = useState('')
  const [checked, select] = useState<string[]>([])
  const [stat, sort] = useState('射程')
  const goals = data.vaultGoals || []
  const weapons = p.items.filter((i) => gearInstance(i) && i.category === '武器' && i.location !== '邮政')
  const duplicates = new Map<number, number>()
  for (const i of weapons) duplicates.set(i.hash, (duplicates.get(i.hash) || 0) + 1)
  const match = (i: OwnedItem) => mode === 'any' || matchesRoll(i.roll, mode)
  const list = weapons.filter(
    (i) =>
      (!dupes || duplicates.get(i.hash)! > 1) &&
      (!type || i.type === type) &&
      match(i) &&
      norm(i.name).includes(norm(q)),
  )
  list.sort((a, b) => (dupes ? a.hash - b.hash : 0) || (b.stats[stat] ?? -1) - (a.stats[stat] ?? -1))
  const selected = weapons.filter((i) => checked.includes(i.instanceId))
  const [limit, more] = useState(12)
  return (
    <section className="vjBox" aria-label="同类比较">
      <div className="vjLine">
        <Layers size={16} />
        <b>同类比较</b>
        <small>已选 {selected.length} / 5 · 可跨搜索条件保留</small>
        <span className="grow" />
        <button className="btn" onClick={() => select([])}>
          清空
        </button>
        <button className="primary" disabled={selected.length < 2} onClick={() => compare(selected)}>
          并排对比
        </button>
      </div>
      <div className="vjLine">
        <button className="btn" aria-pressed={dupes} onClick={() => filter(!dupes)}>
          仅看有同版副本的武器{dupes ? ' ✓' : ''}
        </button>
        <input
          aria-label="同类武器关键词"
          value={q}
          placeholder="输入武器名称"
          onChange={(e) => change(e.target.value)}
        />
        <select aria-label="武器类型" value={type} onChange={(e) => set(e.target.value)}>
          <option value="">全部武器类型</option>
          {[...new Set(weapons.flatMap((i) => (i.type ? [i.type] : [])))].sort().map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <select aria-label="对比玩法" value={mode} onChange={(e) => play(e.target.value as RollMode)}>
          <option value="any">不限推荐</option>
          <option value="pve">PvE 完整推荐</option>
          <option value="pvp">PvP 完整推荐</option>
        </select>
        <select aria-label="比较属性" value={stat} onChange={(e) => sort(e.target.value)}>
          {[
            ...new Set(['射程', '稳定性', '后坐力方向', ...weapons.flatMap((i) => Object.keys(i.stats))]),
          ].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </div>
      <small>
        {list.length} 件 · 按{dupes ? '同版本分组后按' : ''}
        {stat}降序。副本中标示各自用途，排序不代表拆解建议。
      </small>
      {selected.length > 0 && (
        <div className="vjLine">
          {selected.map((i) => (
            <button
              key={i.instanceId}
              className="btn"
              onClick={() => select(checked.filter((x) => x !== i.instanceId))}
            >
              {i.name} · {i.instanceId.slice(-4)} ×
            </button>
          ))}
        </div>
      )}
      <div className="vjCompare">
        {list.slice(0, limit).map((i) => (
          <div key={i.instanceId} className="vjChoice">
            <input
              aria-label={'对比 ' + i.name + ' ' + i.instanceId.slice(-4)}
              type="checkbox"
              checked={checked.includes(i.instanceId)}
              disabled={!checked.includes(i.instanceId) && selected.length >= 5}
              onChange={(e) =>
                select(
                  e.target.checked ? [...checked, i.instanceId] : checked.filter((x) => x !== i.instanceId),
                )
              }
            />
            <button onClick={() => inspect(i)}>
              <b>{i.name}</b> · {i.instanceId.slice(-4)}
              <small>
                {place(i)} · {stat} {i.stats[stat] ?? '—'}
              </small>
            </button>
            <small>
              {[
                i.locked ? '已锁' : '',
                i.equipped ? '穿戴中' : '',
                data.vaultMarks[i.instanceId] === 'star' ? '星标' : '',
                goals.some((g) => goalMatches(g, i)) ? '达成目标' : '',
                matchesRoll(i.roll, 'pve') ? 'PvE' : '',
                matchesRoll(i.roll, 'pvp') ? 'PvP' : '',
                rollLabel(i.roll),
              ]
                .filter(Boolean)
                .join(' · ')}
            </small>
          </div>
        ))}
      </div>
      {list.length > limit && (
        <button className="btn" onClick={() => more(limit + 20)}>
          再显示 20 件
        </button>
      )}
    </section>
  )
}

export function SetPanel({
  profile: p,
  proposed,
  place,
  inspect,
  blocked,
  wait,
  after,
}: {
  proposed?: OwnedItem[]
  blocked: boolean
  wait: (busy: boolean) => void
  after: (message: string) => void
} & Actions) {
  const { data, save, toast } = useApp()
  const sets = data.vaultSets || []
  const role = p.characters.find((c) => c.id === p.characterId)?.role
  const equippedItems = equipped(p)
  const subclass = p.items.find((i) => i.equipped && i.characterId === p.characterId && i.slot === '分支职业')
  const currentSubclass = () => (subclass ? { name: subclass.name, perks: subclass.perks } : undefined)
  const [entry, select] = useState<string>()
  const [branch, spec] = useState(currentSubclass)
  const [items, choose] = useState<VaultLoadItem[]>(() => (proposed || equippedItems).map(captureItem))
  const [name, title] = useState('')
  const [help, note] = useState('')
  const [restore, allow] = useState(false)
  const [preview, review] = useState(!!proposed)
  const [deleting, request] = useState(false)
  const [writing, store] = useState(false)
  const plan = planSet(p, items, restore)
  const owned = new Map(p.items.map((i) => [i.instanceId, i]))
  const local = sets.filter((s) => s.characterId === p.characterId)
  const changed = (list: VaultLoadItem[]) => {
    choose(list)
    review(false)
    request(false)
  }
  const fresh = () => {
    select(undefined)
    title('')
    changed(equippedItems.map(captureItem))
    spec(currentSubclass())
    note('')
    allow(false)
  }
  const load = (set: VaultSet) => {
    select(set.id)
    title(set.name)
    changed(set.items)
    spec(set.subclass)
    note('')
    allow(false)
  }
  const importPlan = (id: string) => {
    const src = data.plans.find((s) => s.id === id)
    if (!src) return
    const targets: VaultLoadItem[] = []
    const issues: string[] = []
    for (const slot of gearSlots) {
      const wanted = src.picks[slot === '职业护甲' ? '职业物品' : slot]
      if (!wanted) continue
      const options = p.items.filter(
        (i) =>
          gearInstance(i) &&
          i.slot === slot &&
          i.atlasId === wanted &&
          ['背包', '仓库', '已装备'].includes(i.location),
      )
      if (options.length === 1) targets.push(captureItem(options[0]))
      else issues.push(slot + (options.length ? '有多个实例' : '未找到'))
    }
    changed(targets)
    title(src.name)
    select(undefined)
    spec(undefined)
    allow(false)
    note(
      '从实验室导入 ' +
        targets.length +
        ' 件唯一匹配装备。技能、模拟属性和增益保留在实验室。' +
        (issues.length ? '请手选' + issues.join('、') + '。' : ''),
    )
  }
  async function commit(copy = false) {
    if (!name.trim() || !items.length) return
    const id = (!copy && entry) || key()
    const set: VaultSet = {
      id,
      name: name.trim(),
      items,
      characterId: p.characterId,
      subclass: branch,
      updated: new Date().toISOString(),
    }
    store(true)
    try {
      await save('vaultSets', [set, ...sets.filter((s) => s.id !== id)])
      select(id)
      toast('已保存本机实例套装')
    } finally {
      store(false)
    }
  }
  async function remove() {
    store(true)
    try {
      await save(
        'vaultSets',
        sets.filter((x) => x.id !== entry),
      )
      fresh()
    } finally {
      store(false)
    }
  }
  async function send(arg: unknown, action = 'vaultSet') {
    if (blocked) return
    wait(true)
    try {
      const reply = await rpc('equipment', { action, arg })
      if (reply?.cancelled) return
      review(false)
      after(
        reply?.data
          ? 'Bungie 已确认配装请求，请核对最新穿戴。'
          : reply?.error || '操作未确认，请同步后核对。',
      )
    } catch {
      after('未收到配装结果。请先核对已完成的动作，不要连续提交。')
    } finally {
      wait(false)
    }
  }
  return (
    <section className="vjBox" aria-label="配装管理">
      <div className="vjLine">
        <PackageCheck size={16} />
        <b>{role} · 本机套装</b>
        <small>
          {local.length} 套 · 角色尾号 {p.characterId.slice(-4)}
        </small>
        <span className="grow" />
        <button className="btn" onClick={fresh}>
          读取当前穿戴
        </button>
        {data.plans?.some((s) => s.role === role) && (
          <select aria-label="从配装实验室导入" value="" onChange={(e) => importPlan(e.target.value)}>
            <option value="">从实验室选方案</option>
            {data.plans
              .filter((s) => s.role === role)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </select>
        )}
      </div>
      {local.length > 0 && (
        <div className="vjLine">
          {local.map((v) => (
            <button
              className="btn"
              key={v.id}
              aria-pressed={entry === v.id}
              title={new Date(v.updated).toLocaleString()}
              onClick={() => load(v)}
            >
              {v.name} · {v.items.length} 件
            </button>
          ))}
        </div>
      )}
      {help && <small role="status">{help}</small>}
      <div className="vjGrid vjLoad">
        {gearSlots.map((slot) => {
          const item = items.find((t) => t.slot === slot)
          const options = p.items
            .filter(
              (i) =>
                gearInstance(i) &&
                i.slot === slot &&
                ['已装备', '背包', '仓库'].includes(i.location) &&
                (i.category === '武器' || i.role === role || i.role === '通用'),
            )
            .sort((a, b) => Number(b.equipped) - Number(a.equipped) || a.name.localeCompare(b.name, 'zh-CN'))
          const row = options.find((i) => i.instanceId === item?.instanceId)
          const rest = items.filter((i) => i.slot !== slot)
          return (
            <div className="vjPiece" key={slot}>
              <div className="vjLine">
                <small>{slot}</small>
                <span className="grow" />
                {row && (
                  <button className="link" onClick={() => inspect(row)}>
                    详情
                  </button>
                )}
              </div>
              <select
                aria-label={'套装 ' + slot}
                value={item?.instanceId || ''}
                onChange={(e) => {
                  const target = owned.get(e.target.value)
                  changed(target ? [...rest, captureItem(target)] : rest)
                }}
              >
                <option value="">不更换</option>
                {item && !row && <option value={item.instanceId}>{item.name} · 不可用</option>}
                {options.map((i) => (
                  <option key={i.instanceId} value={i.instanceId}>
                    {i.name} · {place(i)} · {i.instanceId.slice(-5)}
                    {i.light ? ' · ' + i.light : ''}
                  </option>
                ))}
              </select>
              {item && item.sockets.length > 0 && (
                <details>
                  <summary>特性与模组 · {item.sockets.length}</summary>
                  {item.sockets.map((s) => {
                    const col = row?.loadoutSockets?.find((c) => c.slot === s.slot)
                    const plugs = col ? [col, ...col.available] : []
                    return (
                      <label key={s.slot}>
                        {col?.kind || '插槽'} {s.slot + 1}
                        <select
                          aria-label={slot + ' 插槽 ' + (s.slot + 1)}
                          value={s.hash}
                          disabled={!plugs.length}
                          onChange={(e) => {
                            const target = plugs.find((v) => v.hash === Number(e.target.value))
                            if (!target) return
                            changed([
                              ...rest,
                              {
                                ...item,
                                sockets: item.sockets.map((v) =>
                                  v === s ? { slot: s.slot, hash: target.hash, name: target.name } : v,
                                ),
                              },
                            ])
                          }}
                        >
                          {!plugs.some((v) => v.hash === s.hash) && (
                            <option value={s.hash}>{s.name} · 需手动</option>
                          )}
                          {plugs.map((v) => (
                            <option value={v.hash} key={v.hash}>
                              {v.name}
                              {col?.hash === v.hash ? ' · 当前' : ''}
                            </option>
                          ))}
                        </select>
                      </label>
                    )
                  })}
                </details>
              )}
            </div>
          )
        })}
      </div>
      {branch && (
        <small>
          分支备忘 · {branch.name} · {branch.perks.join(' · ')}
          {subclass && subclass.name !== branch.name ? ' · 当前分支不同' : ''}
        </small>
      )}
      <div className="vjLine">
        <input
          value={name}
          placeholder="给本机套装命名"
          aria-label="本机套装名称"
          maxLength={42}
          onChange={(e) => title(e.target.value)}
        />
        <button
          className="btn"
          disabled={!name.trim() || !items.length || writing}
          onClick={() => void commit()}
        >
          <Bookmark size={14} />
          {entry ? '保存修改' : '保存本机套装'}
        </button>
        {entry && (
          <>
            <button
              className="btn"
              disabled={!name.trim() || !items.length || writing}
              onClick={() => void commit(true)}
            >
              另存一套
            </button>
            <button
              className="btn"
              disabled={writing}
              onClick={() => (deleting ? void remove() : request(true))}
            >
              {deleting ? '确认删除本机记录' : '移除'}
            </button>
            {deleting && (
              <button className="btn" onClick={() => request(false)}>
                取消
              </button>
            )}
          </>
        )}
        <span className="grow" />
        <button
          className="primary"
          disabled={!items.length || blocked}
          aria-expanded={preview}
          onClick={() => review(!preview)}
        >
          {preview ? '收起预览' : '预览应用'}
        </button>
      </div>
      <small>
        仅保存当前选择的装备实例和可读取的插槽。分支技能请手动调整，或在下方使用游戏内配装。更换物品时会带入该物品当前的插槽。游戏操作需要本人授权和桌面确认。
      </small>
      {preview && (
        <div className="vjEntry" aria-label="套装应用预览">
          <label className="vjLine">
            <input type="checkbox" checked={restore} onChange={(e) => allow(e.target.checked)} />
            同时尝试恢复可逆的免费特性、模组
          </label>
          <b>
            转移 {plan.transfers} 件 · 穿戴 {plan.swaps} 件 · 插槽 {plan.plugs.length} 项 · 写入{' '}
            {plan.requests} 次
          </b>
          {plan.arg.items.map((i) => {
            const row = owned.get(i.instanceId)!
            return (
              <div key={i.instanceId} className="vjLine">
                <span>
                  {row.name} · {place(row)} · {i.instanceId.slice(-5)}
                </span>
                <small>
                  {!i.wear
                    ? '保留'
                    : locationKey(row) === p.characterId
                      ? '穿戴'
                      : row.location === '仓库'
                        ? '取出并穿戴'
                        : '经保险库转移并穿戴'}
                </small>
                {i.changes.map((c) => (
                  <small key={c.slot}>
                    {c.from} → {c.to}
                  </small>
                ))}
              </div>
            )
          })}
          {plan.manual.length > 0 && <p className="warn">需手动核对 · {plan.manual.join('、')}</p>}
          {plan.issues.length > 0 && <p className="warn">{plan.issues.join('。')}</p>}
          <small>
            请在轨道、社交空间或离线时使用。确认后会再次读取库存。先转移，再穿戴，最后逐个更换免费插槽。失败时停止，已完成的操作保留。
          </small>
          <div>
            <button
              className="primary"
              disabled={blocked || !!plan.issues.length || !plan.requests}
              onClick={() => void send(plan.arg)}
            >
              {plan.requests ? '核对并应用套装' : '无需提交'}
            </button>
          </div>
        </div>
      )}
      {!!(p.loadouts?.length || p.emptyLoadouts?.length) && (
        <details>
          <summary>游戏内配装 · {p.loadouts?.length || 0} 套</summary>
          <p>
            游戏内套装按 Bungie
            槽位应用。快照保存游戏当前的穿戴、技能和模组。本机编辑内容需先应用并核对。请勿在同步后同时从游戏修改目标槽位。
          </p>
          {p.loadouts?.map((v) => (
            <div key={v.index} className="vjEntry">
              <div className="vjLine">
                <b>第 {v.index + 1} 套</b>
                <span className="grow" />
                <button
                  className="btn"
                  disabled={blocked}
                  onClick={() => void send(String(v.index), 'equipLoadout')}
                >
                  应用游戏内配装
                </button>
              </div>
              <small>{v.items.join(' · ')}</small>
              {!!v.plugs?.length && <small>{v.plugs.join(' · ')}</small>}
            </div>
          ))}
          <div className="vjLine">
            {p.emptyLoadouts?.map((snapshot) => (
              <button
                className="btn"
                disabled={blocked || equippedItems.length !== 8 || !!p.inventoryWarning}
                key={snapshot}
                onClick={() =>
                  void send({
                    characterId: p.characterId,
                    snapshot,
                    items: equippedItems.map((i) => i.instanceId),
                  })
                }
              >
                保存当前穿戴到第 {snapshot + 1} 个空位
              </button>
            ))}
          </div>
        </details>
      )}
    </section>
  )
}

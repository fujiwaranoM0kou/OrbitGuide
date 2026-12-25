import { Fragment, useEffect, useRef, useState } from 'react'
import { ChevronsUp, Layers3, Search, X } from 'lucide-react'
import { localIndex } from './definitions'
import poolsUrl from './data/perk-pools.json?url'
import { norm } from './core'
import { LinkBtn } from './ui'
import './perks.css'
import { PerkNumbers } from './PerkNumbers'

type Plug = { name: string; text: string; icon?: string }
type Group = { tab: string; title: string; mode: string; base: number[]; enhanced?: number[] }
type Edition = { hash: number; groups: number[]; heldOnly?: boolean }
type Pools = { items: Record<string, Edition[]>; groups: Group[]; plugs: Record<number, Plug> }
const tabs = ['特性', '异域特性', '护甲特性', '部件', '固有与原始', '护甲原型', '模组']
const spiritsUrl = 'https://www.bungie.net/7/zh-chs/News/article/twid-05-09-2024'

let request: Promise<Pools> | undefined
function loadPools() {
  return (request ??= localIndex('perk-pools.json', poolsUrl)
    .then((data: Pools) => {
      if (!data.items || !data.groups || !data.plugs) throw Error('Invalid local index')
      return data
    })
    .catch((error) => {
      request = undefined
      throw error
    }))
}
export function usePools(enabled: boolean) {
  const [db, set] = useState<Pools | null | undefined>()
  useEffect(() => {
    if (!enabled) return
    let active = true
    void loadPools().then(
      (data) => {
        if (active) set(data)
      },
      () => {
        if (active) set(null)
      },
    )
    return () => {
      active = false
    }
  }, [enabled])
  return db
}

// Each query term requires a different socket in the displayed edition.
// Matching across two reissues, or two options in the same column, is misleading.
export function perkFilter(db: Pools, query: string) {
  const parts = query.trim().split(/\s+/).map(norm).filter(Boolean)
  if (!parts.length || parts.length > Math.max(...Object.values(db.items).map((v) => v[0].groups.length)))
    return () => false
  const names = new Map(Object.entries(db.plugs).map(([hash, p]) => [Number(hash), norm(p.name)]))
  const matches = db.groups.map((g) => {
    if (g.tab === '模组') return []
    const values = [...g.base, ...(g.enhanced || [])].map((h) => names.get(h)!)
    return parts.map((q) => values.some((n) => n.includes(q)))
  })
  return (id: string) => {
    const ids = db.items[id]?.[0].groups || []
    const distinct = (index: number, remaining: number[]): boolean =>
      index === parts.length ||
      remaining.some(
        (i) =>
          matches[i][index] &&
          distinct(
            index + 1,
            remaining.filter((k) => k !== i),
          ),
      )
    return parts.length <= ids.length && distinct(0, ids)
  }
}

export function PerkSearch({ value, change }: { value: string; change: (s: string) => void }) {
  return (
    <div className="perkSearch">
      <div className="input">
        <Search size={16} />
        <input
          aria-label="按词条筛选"
          placeholder="按 Perk 筛选，空格分列"
          value={value}
          onChange={(e) => change(e.target.value)}
        />
        {value && (
          <button aria-label="清除词条筛选" onClick={() => change('')}>
            <X size={15} />
          </button>
        )}
      </div>
      <small>只查图鉴版的特性、部件和原型。多个词需分属不同列。</small>
    </div>
  )
}

function Socket({ group, plugs, enhanced }: { group: Group; plugs: Pools['plugs']; enhanced: boolean }) {
  const [chosen, pick] = useState<number>()
  const effect = useRef<HTMLDivElement>(null)
  useEffect(() => {
    effect.current?.scrollIntoView({ block: 'nearest' })
  }, [chosen])
  const ids = enhanced ? group.enhanced : group.base
  if (!ids?.length) return null
  const selected = chosen === undefined ? undefined : plugs[chosen]
  const other = (enhanced ? group.base : group.enhanced)
    ?.map((h) => plugs[h])
    .find((p) => p.name === selected?.name)
  return (
    <div className="perkSocket">
      <div className="perkHead">
        <strong>{group.title}</strong>
        <small>
          {enhanced ? '强化' : group.mode} · {ids.length}
        </small>
      </div>
      <div className="perkOptions">
        {Array.from({ length: Math.ceil(ids.length / 2) }, (_, i) => {
          const pair = ids.slice(i * 2, i * 2 + 2)
          return (
            <Fragment key={i}>
              {pair.map((h) => {
                const p = plugs[h]
                return (
                  <button
                    type="button"
                    key={h}
                    aria-expanded={h === chosen}
                    onClick={() => pick(h === chosen ? undefined : h)}
                    title={p.text}
                  >
                    {p.icon && (
                      <img
                        alt=""
                        loading="lazy"
                        src={'https://www.bungie.net/common/destiny2_content/icons/' + p.icon}
                        onError={(e) => (e.currentTarget.hidden = true)}
                      />
                    )}
                    {p.name}
                  </button>
                )
              })}
              {selected && chosen !== undefined && pair.includes(chosen) && (
                <div className="perkText" ref={effect}>
                  <strong>
                    {selected.name}
                    {enhanced ? ' · 强化' : ''}
                  </strong>
                  {selected.text}
                  <PerkNumbers hash={chosen} />
                  {other && other.text !== selected.text && (
                    <>
                      <strong>{enhanced ? '普通效果' : '强化效果'}</strong>
                      {other.text}
                    </>
                  )}
                </div>
              )}
            </Fragment>
          )
        })}
      </div>
    </div>
  )
}

function Columns({ version, db, alternate }: { version: Edition; db: Pools; alternate: boolean }) {
  const all = version.groups.map((i) => db.groups[i])
  const available = tabs.filter((t) => all.some((g) => g.tab === t))
  const [tab, select] = useState(available[0])
  const [enhanced, enhance] = useState(false)
  const groups = all.filter((g) => g.tab === tab)
  const hasUpgrade = groups.some((g) => g.enhanced?.length)
  const visible = groups.filter((g) => (enhanced ? g.enhanced?.length : g.base.length))
  if (!available.length) return <small>本版清单未列出可展示的特性、原型或模组。</small>
  return (
    <>
      {alternate && (
        <small className="perkVersion">
          已切换词条池。其他资料仍对应图鉴版。
          <LinkBtn url={'https://www.light.gg/db/zh-chs/items/' + version.hash + '/'}>查看此版本</LinkBtn>
        </small>
      )}
      <div className="perkTabs">
        {available.map((t) => (
          <button
            type="button"
            key={t}
            aria-pressed={t === tab}
            onClick={() => {
              select(t)
              enhance(false)
            }}
          >
            {t === '模组' ? '可装模组' : t}
          </button>
        ))}
        {hasUpgrade && (
          <button
            type="button"
            className="perkUpgrade"
            aria-pressed={enhanced}
            onClick={() => enhance(!enhanced)}
          >
            <ChevronsUp size={15} />
            {enhanced ? '返回普通版' : '查看强化版'}
          </button>
        )}
      </div>
      <div className={'perkColumns' + (visible.length === 1 || tab === '模组' ? ' single' : '')}>
        {visible.map((g) => (
          <Socket
            key={tab + '-' + all.indexOf(g) + '-' + enhanced}
            group={g}
            plugs={db.plugs}
            enhanced={enhanced}
          />
        ))}
      </div>
      <div className="perkFoot">
        {tab === '异域特性' ? (
          <>
            <span>两列各取一条，共 {groups.reduce((total, g) => total * g.base.length, 1)} 种组合。</span>
            <LinkBtn url={spiritsUrl}>Bungie 官方分栏表</LinkBtn>
          </>
        ) : tab === '模组' ? (
          '模组需自行安装，能否使用还取决于插槽、解锁状态和能量。'
        ) : enhanced ? (
          '只显示清单列出的强化版。实际强化条件取决于武器版本和解锁进度。'
        ) : tab === '部件' ? (
          'Bungie 清单中的候选部件可能还受武器类型、塑形和获取方式限制。'
        ) : tab === '护甲原型' ? (
          '原型决定主要和次要属性。具体数值和第三属性请查看实际掉落。'
        ) : (
          '来源为 Bungie 静态清单。候选包括部分塑形选项，实际掉落受版本与获取方式限制。'
        )}
      </div>
    </>
  )
}

export function PerkPools({ id, ownedHash }: { id: string; ownedHash?: number }) {
  const db = usePools(true)
  const [choice, set] = useState<number>()
  const versions = db?.items[id]?.filter((v) => !v.heldOnly || v.hash === ownedHash)
  if (!db || !versions?.length)
    return <small>{db === undefined ? '正在读取本地词条…' : '未能读取此物品的本地词条索引。'}</small>
  const matched = versions.findIndex((v) => v.hash === ownedHash)
  const index = choice ?? Math.max(0, matched)
  return (
    <section className="perkPools" aria-label="Perk 词条池">
      <div className="perkHead">
        <h2>
          <Layers3 />
          Perk 词条池
        </h2>
        {versions.length > 1 && (
          <select aria-label="切换词条版本" value={index} onChange={(e) => set(Number(e.target.value))}>
            {versions.map((v, i) => (
              <option key={v.hash} value={i}>
                {matched === i ? '持有版本' : i === 0 ? '图鉴版' : '其他版本'} · {v.hash}
              </option>
            ))}
          </select>
        )}
      </div>
      {ownedHash && matched < 0 && (
        <small className="perkVersion">
          未收录你持有的版本（{ownedHash}）。下方显示同名物品的资料，词条可能不同。
        </small>
      )}
      {versions[index].groups.length > 0 &&
        versions[index].groups.every((i) => db.groups[i].tab === '模组') && (
          <small>这件护甲在清单中只列出了可装模组，没有独立的随机特性池。</small>
        )}
      <Columns key={index} db={db} version={versions[index]} alternate={index > 0} />
    </section>
  )
}

import { createContext, useContext, useRef, useState } from 'react'
import {
  Crown,
  ThumbsUp,
  Copy,
  ThumbsDown,
  Component,
  CircleHelp,
  ArrowLeftRight,
  Check,
  Minus,
} from 'lucide-react'
import type { OwnedItem, Profile, Roll, RollMatch, WishInfo } from './guardianTypes'
import {
  columns,
  labels,
  matchesRoll,
  modes,
  rollLabel,
  type DetailedRoll,
  type MatchedPerk,
  type Plug,
} from './vaultRules'
export { matchesRoll, rollLabel } from './vaultRules'
import { LinkBtn } from './ui'
import './rolls.css'

const badges = { god: Crown, keep: ThumbsUp, core: Component, compare: Copy, review: ThumbsDown }
export type RollFilter = keyof typeof badges
const priority: Record<string, string> = { low: '低', medium: '中', high: '高', niche: '特定用途' }
const hints: Record<RollFilter, string> = {
  god: '完整命中作者明确标记为 God 的一条组合',
  keep: '完整命中其他 DIM 推荐，或 Aegis S / A 级或高优先级组合',
  core: '同一条推荐中的两项主要特性都已具备，仍缺部分部件',
  compare: '另一件相同物品编号的武器命中了更高档的完整推荐，点开对比',
  review: '仅收录作者明确不推荐且未受保护的武器，不会自动拆解',
}

export function RollBadge({ roll, comparing }: { roll?: Roll; comparing: boolean }) {
  if (!roll) return null
  const kind = roll.compareTo && (comparing || !(roll.status in badges)) ? 'compare' : roll.status
  if (!(kind in badges)) return null
  const Mark = badges[kind as RollFilter]
  return (
    <i className={'rollBadge roll-' + kind} aria-label={labels[kind]}>
      <Mark size={13} />
    </i>
  )
}

export function RollBar({
  profile,
  active,
  select,
}: {
  profile: Profile
  active: string
  select: (s: string) => void
}) {
  const [help, show] = useState(false)
  const info = profile.wishlist
  if (!info) return null
  const inventory = profile.items.filter((i) => i.roll && i.location !== '账号物品')
  return (
    <div className="rollBar">
      <div className="rollControls">
        <small title="含保险库、角色背包和已装备物品">全库存</small>
        {(Object.keys(badges) as RollFilter[]).map((key) => {
          const Icon = badges[key]
          const items = inventory.filter((i) => matchesRoll(i.roll, key))
          const stored = items.filter((i) => i.location === '仓库').length
          return (
            <button
              type="button"
              className={'roll-' + key}
              key={key}
              aria-pressed={active === key}
              title={hints[key] + '。保险库 ' + stored + ' 件，含角色共 ' + items.length + ' 件。'}
              onClick={() => select(active === key ? '' : key)}
            >
              <Icon size={15} />
              {labels[key]} <b>{items.length}</b>
            </button>
          )
        })}
        <button type="button" className="rollExplain" aria-expanded={help} onClick={() => show(!help)}>
          <CircleHelp size={14} />
          评价依据
        </button>
      </div>
      {info.activeOnly && (
        <small className="warn">本次只读取到当前插槽，尚未计入可切换的 Perk。已暂停可拆判断。</small>
      )}
      {help && (
        <div className="rollHelp">
          <strong>DIM 社区清单与 Aegis 终局分析</strong>
          <small>
            数字统计保险库和角色全部武器。按武器版本逐行匹配，计入已选和可切换的
            Perk。普通版及对应强化版视为同一项。
          </small>
          {(Object.keys(badges) as RollFilter[]).map((k) => (
            <small key={k}>
              <b className={'roll-' + k}>{labels[k]}</b> {hints[k]}。
            </small>
          ))}
          <small>
            未命中、未收录和较低 Tier
            均不代表可拆。已锁定、追踪、穿戴、异域、塑形、强化、大师杰作和邮政物品不列为可拆候选。搜索 is:pve
            或 is:pvp 可查完整推荐。
          </small>
          <div className="rollLinks">
            <LinkBtn url="https://github.com/DestinyItemManager/DIM/wiki/Wish-Lists">DIM 说明</LinkBtn>
            <LinkBtn url={info.source}>Choosy Voltron · {info.revision.slice(0, 7)}</LinkBtn>
            <LinkBtn url={info.aegis}>Aegis · JxP 清单</LinkBtn>
          </div>
        </div>
      )}
    </div>
  )
}

function Match({ match: m, info, item }: { match: RollMatch; info: WishInfo; item: OwnedItem }) {
  const source = m.source
  const marked = source.god.includes(m.mode)
  const hit = m.perks.filter((p) => p.state !== 'missing').length
  const selected = m.perks.filter((p) => p.state === 'active').length
  const url = (m.list === 'dim' ? info.source : info.aegis) + '#L' + m.line
  return (
    <>
      <div className="rollFacts">
        <strong className={'roll-' + m.level}>{labels[m.level]}</strong>
        <small>
          {hit}/{m.perks.length} 项{selected < hit ? ' · ' + (hit - selected) + ' 项需切换' : ''}
        </small>
        <small>{modes[m.mode]}</small>
        {marked && <small>作者标记 God</small>}
        {source.tier && <small>原作 Tier {source.tier}</small>}
        {source.priority && <small>原作优先级 · {priority[source.priority] || source.priority}</small>}
      </div>
      <div className="rollParts">
        {m.perks.map((p: MatchedPerk) => {
          const G = p.state === 'active' ? Check : p.state === 'available' ? ArrowLeftRight : Minus
          const actual = columns(item.roll)
            .find((c) => c.slot === p.slot)
            ?.plugs.find((plug) => plug.base === p.base && plug.active === (p.state === 'active'))
          const equivalent = actual && actual.hash !== p.hash
          return (
            <span
              key={p.hash}
              className={'part-' + p.state}
              title={'清单 #' + p.hash + (actual ? ' · 实际 #' + actual.hash : '')}
            >
              <G size={13} />
              {p.slot != null && <b>#{p.slot}</b>}
              {p.name}
              {equivalent && <b>强化等效</b>}
              <small>{{ active: '已选', available: '可切换', missing: '未匹配' }[p.state]}</small>
            </span>
          )
        })}
      </div>
      <small>
        {m.level === 'miss'
          ? '该组合来自下方清单，仅供对照。未命中不代表可拆。'
          : m.level === 'reference'
            ? '仅展示原作评级与词条，不据此判断是否分解。'
            : m.level === 'core'
              ? '两项主特性相符，整套组合尚未命中。'
              : '已具备该行列出的全部 Perk。清单未列出的部件和大师杰作不参与判断。'}
      </small>
      <small className="rollTitle">{source.title}</small>
      <div className="rollLinks">
        {source.origin && <LinkBtn url={source.origin}>原始资料</LinkBtn>}
        <LinkBtn url={url}>
          {m.list === 'dim' ? 'DIM' : 'Aegis'} 第 {m.line} 行
        </LinkBtn>
      </div>
      <details>
        <summary>查看原始组合编号</summary>
        <code>
          dimwishlist:item={item.hash}&amp;perks={m.perks.map((p) => p.hash).join(',')}
        </code>
      </details>
    </>
  )
}

export const CopyContext = createContext<{
  copies: OwnedItem[]
  location: (i: OwnedItem) => string
  open: (i: OwnedItem) => void
} | null>(null)

function SlotTable({ item }: { item: OwnedItem }) {
  const board = useContext(CopyContext)
  const [different, setDifferent] = useState(false)
  const all = [item, ...(board?.copies || [])]
  const slots = Array.from(new Set(all.flatMap((r) => columns(r.roll).map((c) => c.slot)))).sort(
    (a, b) => a - b,
  )
  if (!slots.length) return null
  const multiple = all.length > 1
  const groups = slots.map((slot) => {
    const cells = all.map((r) => columns(r.roll).find((c) => c.slot === slot)?.plugs || [])
    const kind = cells
      .flat()[0]
      .kind.replace(/^强化/, '')
      .replace(/^特征$/, '特性')
    const signature = (ps: Plug[]) =>
      ps
        .map((p) => p.base + '/' + Number(p.active))
        .sort()
        .join(',')
    return { slot, kind, cells, changed: new Set(cells.map(signature)).size > 1 }
  })
  const visible = different ? groups.filter((g) => g.changed) : groups
  return (
    <section className="rollMatrix" aria-label={multiple ? '同版副本逐列比较' : '实例插槽'}>
      <div className="rollLine">
        <strong>
          {multiple ? '同版副本 · ' + all.length + ' 把' : '实际插槽'} <span>#{item.hash}</span>
        </strong>
        {multiple && (
          <button className="lit" aria-pressed={different} onClick={() => setDifferent(!different)}>
            {different ? '显示全部插槽' : '仅看差异'}
          </button>
        )}
      </div>
      <small>
        ✓ 已选　⇄ 可切换　# 为接口插槽编号。{multiple && '强化与普通对应项按等效比较，点副本位置查看详情。'}
      </small>
      <div className="rollViewport" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th scope="col">{multiple ? '位置' : '插槽'}</th>
              {all.map((r, i) => (
                <th key={r.instanceId} scope="col">
                  {i ? (
                    <button className="link" onClick={() => board?.open(r)}>
                      {i + 1} · {board?.location(r)}
                    </button>
                  ) : multiple ? (
                    '1 · 当前'
                  ) : (
                    '词条'
                  )}
                  {multiple && (
                    <small>
                      {[
                        r.light != null ? '✦ ' + r.light : '',
                        r.locked ? '已锁定' : '',
                        r.equipped ? '已装备' : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {multiple && (
              <tr>
                <th scope="row">清单</th>
                {all.map((r) => (
                  <td key={r.instanceId} className={'roll-' + r.roll?.status}>
                    <b>{rollLabel(r.roll) || '暂无评价'}</b>
                    {(r.roll as DetailedRoll)?.activeOnly && <small>仅当前插槽</small>}
                  </td>
                ))}
              </tr>
            )}
            {visible.map(({ slot, kind, cells, changed }) => (
              <tr key={slot} className={changed ? 'rollDifference' : ''}>
                <th scope="row">
                  #{slot} {kind}
                </th>
                {cells.map((plugs, i) => (
                  <td key={all[i].instanceId}>
                    {!plugs.length && '—'}
                    {plugs.map((p) => (
                      <span
                        key={p.hash}
                        className={p.active ? 'isActive' : ''}
                        title={p.kind + ' #' + p.hash}
                      >
                        {p.active ? (
                          <Check size={12} aria-label="已选" />
                        ) : (
                          <ArrowLeftRight size={12} aria-label="可切换" />
                        )}
                        {p.name}
                        {p.kind.startsWith('强化') && <em>强</em>}
                      </span>
                    ))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!visible.length && <small>已读取的插槽和可选项等效，仍可核对光等和属性。</small>}
    </section>
  )
}

export function RollPanel({
  item,
  info,
  onCompare,
}: {
  item: OwnedItem
  info: WishInfo
  onCompare: () => void
}) {
  const [chosen, choose] = useState('')
  const roll: DetailedRoll | undefined = item.roll
  const matrix = useRef<HTMLDivElement>(null)
  const board = useContext(CopyContext)
  if (!roll) return null
  const rows = roll.examples || []
  const selected = rows.find((r) => r.list + r.mode === chosen) || rows[0]
  return (
    <section className="rollPanel" aria-label="武器评价">
      <div className="rollLine">
        <strong>武器评价</strong>
        {roll.compareTo && (
          <button
            type="button"
            className="roll-compare"
            onClick={() => {
              onCompare()
              if (board?.copies.length && matrix.current?.childElementCount)
                matrix.current.scrollIntoView({ block: 'start' })
            }}
          >
            <Copy size={14} />
            重复待比较 · 查看同版
          </button>
        )}
      </div>
      {roll.compareTo && <small>另有同版武器命中了更高档的完整推荐，建议对照玩法和实际属性。</small>}
      {roll.negative && roll.status !== 'incomplete' && (
        <div className="rollNegative">
          <strong>
            {roll.status === 'review'
              ? '可拆候选 · 作者明确不推荐此版本'
              : roll.status === 'protected'
                ? '已保护 · 跳过可拆判断'
                : '清单有不同意见，保留正向匹配'}
          </strong>
          <small>该负面评价针对整个物品版本，未逐条评价你的 Perk。请先核对用途和收藏价值。</small>
          <LinkBtn url={info.source + '#L' + roll.negative.line}>
            {roll.negative.source.title} · {roll.negative.line}
          </LinkBtn>
        </div>
      )}
      {roll.status === 'incomplete' && <small>未取得完整的实例插槽或可切换项，已暂停可拆判断。</small>}
      {roll.activeOnly && roll.status !== 'incomplete' && (
        <small>本次仅取得已选词条，匹配结果可能不完整。</small>
      )}
      {roll.status === 'unlisted' && (
        <small>清单未收录这个武器版本的 Perk 组合。不能据此判断是否值得保留。</small>
      )}
      {rows.length > 1 && (
        <div className="rollTabs">
          {rows.map((m) => (
            <button
              type="button"
              key={m.list + m.mode}
              aria-pressed={m === selected}
              onClick={() => choose(m.list + m.mode)}
            >
              {m.list === 'dim' ? 'DIM' : 'Aegis'} · {modes[m.mode]}
            </button>
          ))}
        </div>
      )}
      {selected && (
        <Match key={selected.line + '-' + selected.mode} match={selected} info={info} item={item} />
      )}
      <div ref={matrix}>
        <SlotTable item={item} />
      </div>
    </section>
  )
}

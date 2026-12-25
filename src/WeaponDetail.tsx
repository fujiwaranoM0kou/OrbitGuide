import { useState } from 'react'
import { Check, LockKeyhole, ArrowUpRight, ChevronsUp, Crosshair, Zap } from 'lucide-react'
import { usePools } from './PerkPools'
import { PerkNumbers } from './PerkNumbers'
import { type DetailedRoll, type Plug } from './vaultRules'
import { sockets } from './vaultPlanning'
import type { RowInfo } from './guardianRules'
import type { OwnedItem } from './guardianTypes'
import { useApp, Icon, Favorite } from './ui'
import './weaponDetail.css'

export function TierBadge({ item, short = false }: { item: OwnedItem; short?: boolean }) {
  const n = item.gearTier
  if (n == null)
    return short ? null : (
      <small className="gearMissing" title="Bungie 未提供这件物品的 gearTier">
        阶级未提供
      </small>
    )
  if (short) return <b className={'gearMini level' + n}>T{n}</b>
  return (
    <div className={'gearTier level' + n} title="Bungie 装备实例阶级" aria-label={'装备阶级 T' + n}>
      <b>T{n}</b>
      <span aria-hidden>
        {[1, 2, 3, 4, 5].map((v) => (
          <i key={v} className={v <= n ? 'on' : ''} />
        ))}
      </span>
    </div>
  )
}

const core = (v: Plug) => ['特性', '特征'].includes(v.kind.replace(/^强化/, ''))
const compactKind = (v: Plug) =>
  core(v) ? '特性' : v.kind.replace(/^强化/, '').replace(/^原始特性$/, '原始')
const primaryStats = [
  '冲击力',
  '射程',
  '稳定性',
  '操控性',
  '填装速度',
  '瞄准辅助',
  '空中效率',
  '后坐力方向',
  '每分钟发射数',
  '充能时间',
  '拉弓时间',
  '弹匣',
]
const meters = new Set([
  '冲击力',
  '射程',
  '稳定性',
  '操控性',
  '填装速度',
  '瞄准辅助',
  '空中效率',
  '后坐力方向',
  '爆炸范围',
  '速度',
  '精度',
  '防御抗性',
  '挥剑速度',
  '防御效率',
  '充能速率',
])
function WeaponStats({ item }: { item: OwnedItem }) {
  const [full, more] = useState(false)
  const keys = [...new Set([...primaryStats, ...Object.keys(item.stats)])].filter(
    (k) => item.stats[k] != null,
  )
  if (!keys.length) return null
  return (
    <section className="weaponStats" aria-label="实际属性">
      <div className="wdCap">
        武器属性
        {keys.length > 7 && (
          <button onClick={() => more(!full)}>{full ? '收起' : '全部 ' + keys.length}</button>
        )}
      </div>
      {keys.slice(0, full ? undefined : 7).map((k) => (
        <div key={k}>
          <span>{k}</span>
          {meters.has(k) ? <meter value={item.stats[k]} min={0} max={100} aria-label={k} /> : <i />}
          <b>{item.stats[k]}</b>
        </div>
      ))}
    </section>
  )
}

function PlugMark({ hash, icon, name }: { hash: number; icon?: string; name: string }) {
  const [bad, fail] = useState('')
  return icon && bad !== icon ? (
    <img
      alt=""
      key={hash}
      loading="lazy"
      src={'https://www.bungie.net/common/destiny2_content/icons/' + icon}
      onError={() => fail(icon)}
    />
  ) : (
    <span aria-hidden>{name.slice(0, 1)}</span>
  )
}

export function WeaponDetail({ row, location }: { row: RowInfo; location: string }) {
  const { open } = useApp()
  const { record: r, ref, entry, tags } = row
  const parts = sockets(r)
  const gear = parts.filter((c) => c.plugs.length)
  const traits = gear.map((c) => c.plugs.filter(core)).filter((list) => list.length)
  const only = (r.roll as DetailedRoll | undefined)?.activeOnly || r.activeOnly
  const pools = usePools(!!gear.length)
  const [selection, pick] = useState('')
  const options = gear.flatMap((c) => c.plugs.map((p) => ({ id: c.slot + '-' + p.hash, p })))
  const selected =
    options.find((v) => v.id === selection) ??
    options.find((v) => v.p.active && core(v.p)) ??
    options.find((v) => v.p.active) ??
    options[0]
  const tip = selected?.p && pools?.plugs[selected.p.hash]
  // Compare only an unambiguous counterpart on this exact Manifest edition.
  const upgraded = selected?.p.kind.startsWith('强化')
  const versions = pools?.items[ref?.id || 'a-' + r.hash]
  const edition = versions?.find((v) => v.hash === r.hash)
  const alternatives = new Set(
    edition?.groups.flatMap((id) => {
      const g = pools!.groups[id]
      if (!(upgraded ? g.enhanced : g.base)?.includes(selected?.p.hash)) return []
      return (upgraded ? g.base : g.enhanced || []).filter((h) => pools?.plugs[h]?.name === tip?.name)
    }),
  )
  const counterpart = alternatives.size === 1 ? pools?.plugs[[...alternatives][0]] : undefined
  const colors = tags.filter((t) => !['通用', r.tier, r.type, r.slot, r.location].includes(t))
  const other = r.perks.filter((name) => !options.some((v) => v.p.name === name))
  let trait = 0
  return (
    <section className="weaponView" data-exotic={r.tier === '异域'}>
      <div className="wdTop">
        <Icon item={entry} />
        <div className="wdTitle">
          <div className="wdType">{[r.tier, r.type, r.slot].filter(Boolean).join('　')}</div>
          <h3>
            {r.name}
            {r.locked && <LockKeyhole size={14} aria-label="已锁定" />}
          </h3>
          <small>{[location, ...colors].filter(Boolean).join(' · ')}</small>
        </div>
        <div className="wdNumbers">
          <TierBadge item={r} />
          {r.light != null && (
            <strong>
              <Zap size={15} fill="currentColor" />
              {r.light}
            </strong>
          )}
        </div>
      </div>
      <div className="wdBody">
        <div className="wdSockets">
          <div className="wdCap">
            武器特性
            {traits.length > 0 && (
              <span className="wdCount" title="按所在插槽统计当前和可切换的特性，不含枪管、弹匣和原始特性">
                {only ? '仅已选' : '特性列'}　{traits.map((c) => c.length).join(' + ')}　Perk
              </span>
            )}
          </div>
          {selected && (
            <>
              <div className="wdColumns">
                {gear.map((c) => {
                  const name = compactKind(c.plugs[0])
                  return (
                    <div className="wdColumn" key={c.slot}>
                      <small>
                        {name}
                        {name === '特性' && ++trait}
                      </small>
                      {c.plugs.map((p) => {
                        const id = c.slot + '-' + p.hash
                        const plug = pools?.plugs[p.hash]
                        const label = p.name + ' · ' + p.kind + ' · ' + (p.active ? '已选' : '备选')
                        return (
                          <button
                            key={id}
                            className={
                              'wdPlug' +
                              (p.active ? ' equipped' : '') +
                              (p.kind.startsWith('强化') ? ' upgraded' : '')
                            }
                            title={label}
                            aria-label={label}
                            aria-pressed={selected.id === id}
                            onClick={() => pick(id)}
                            onFocus={() => pick(id)}
                          >
                            <span className="wdGem">
                              <PlugMark name={p.name} hash={p.hash} icon={plug?.icon} />
                              {p.active && <Check size={12} />}{' '}
                              {p.kind.startsWith('强化') && <ChevronsUp size={13} />}
                            </span>
                            <span>{p.name}</span>
                          </button>
                        )
                      })}
                    </div>
                  )
                })}
              </div>
              <div className="wdReadout" aria-live="polite">
                <div>
                  <strong>{selected.p.name}</strong>
                  <span>
                    {selected.p.kind} · {selected.p.active ? '已选' : '备选'}
                  </span>
                </div>
                {tip?.text && <p>{tip.text}</p>}
                <PerkNumbers hash={selected.p.hash} />
                {counterpart?.text && (
                  <details className="wdVariant" key={selected.id}>
                    <summary>{upgraded ? '普通' : '强化'}效果对照</summary>
                    <p>
                      {counterpart.text === tip?.text
                        ? '两版图鉴说明一致，暂无可核对的数值差异。'
                        : counterpart.text}
                    </p>
                    <small>同版武器的图鉴词条，实际可选项见上方插槽。</small>
                  </details>
                )}
              </div>
              <div className="wdKey">
                <Check size={12} />
                已选　
                <ChevronsUp size={13} />
                强化　点按查看效果
              </div>
              {only && <small>仅收到当前插槽，备选数量未知。</small>}
            </>
          )}
          {!selected && (
            <div className="wdFallback">
              {r.perks.length
                ? r.perks.map((p, i) => <span key={i}>{p}</span>)
                : '此实例未返回可识别的词条。'}
            </div>
          )}
          {selected && !!other.length && (
            <details className="wdOther">
              <summary>其他生效效果 · {other.length}</summary>
              <p>{other.join(' · ')}</p>
            </details>
          )}
        </div>
        <WeaponStats item={r} />
      </div>
      {ref && (
        <div className="wdLinks">
          <button className="link" onClick={() => open(ref, r.hash)}>
            <Crosshair size={14} />
            图鉴与完整词条池 <ArrowUpRight size={12} />
          </button>
          <Favorite item={ref} />
        </div>
      )}
    </section>
  )
}

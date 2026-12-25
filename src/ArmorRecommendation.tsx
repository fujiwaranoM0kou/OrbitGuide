import { useMemo, useState } from 'react'
import { Layers3 } from 'lucide-react'
import { armor, stats } from './ownedPlan'
import { optimizeArmor, usableArmor } from './vaultArmor'
import type { Item } from './core'
import type { Profile } from './guardianTypes'
import type { LabPlan } from './labEngine'
import { useApp } from './ui'

export function ArmorRecommendation({
  profile,
  p,
  patch,
  lookup,
}: {
  profile: Profile
  p: LabPlan
  patch: (changes: Partial<LabPlan>) => void
  lookup: Map<string, Item>
}) {
  const { toast } = useApp()
  const choices = useMemo(
    () =>
      usableArmor(profile).filter((item) => {
        const piece = lookup.get(item.atlasId || '')
        const slot = item.slot === '职业护甲' ? '职业物品' : item.slot
        return (
          piece?.category === '装备' &&
          piece.tags.includes('异域') === (item.tier === '异域') &&
          (piece.tags.includes(p.role) || piece.tags.includes('通用')) &&
          (!piece.tags.includes('棱镜') || p.element === '棱镜') &&
          (slot === '职业物品' || piece.tags.includes(slot))
        )
      }),
    [profile, p.role, p.element, lookup],
  )
  const [pin, setPin] = useState('')
  const [result, show] = useState<{ from: Profile; out: ReturnType<typeof optimizeArmor> }>()
  const current = result?.from === profile ? result.out : undefined
  const optimize = () => {
    const goals = Object.fromEntries(stats.map((key, i) => [key, p.goals?.[i] || 0]))
    show({ from: profile, out: optimizeArmor({ ...profile, items: choices }, goals, pin) })
  }
  function apply() {
    if (!current || current.items.length !== armor.length) return
    const picks = { ...p.picks }
    const matrix = current.items.map((item, j) => {
      picks[armor[j]] = item.atlasId!
      return stats.map((key) => item.stats[key] ?? 0)
    })
    patch({ picks, stats: matrix })
    toast('已更新本地护甲草稿，游戏装备未改动。')
  }
  return (
    <section className="labCard">
      <div className="split wrap">
        <h3>
          <Layers3 size={16} />
          按目标匹配库存
        </h3>
        <div className="actions">
          <select
            aria-label="保留异域护甲"
            value={pin}
            onChange={(e) => {
              setPin(e.target.value)
              show(undefined)
            }}
          >
            <option value="">自动选择异域护甲</option>
            {choices
              .filter((item) => item.tier === '异域')
              .map((item) => (
                <option key={item.instanceId} value={item.instanceId}>
                  {item.name} · {item.location} · {stats.map((k) => item.stats[k] || 0).join('/')}
                </option>
              ))}
          </select>
          <button className="btn" disabled={!p.goals?.some(Boolean)} onClick={optimize}>
            计算组合
          </button>
        </div>
      </div>
      <p>
        填写上方目标后，从当前角色及仓库的 {choices.length}{' '}
        件可识别护甲中优先缩小各项目标缺口。只将所选护甲和属性写入草稿。
      </p>
      {current &&
        (current.items.length === 5 ? (
          <div>
            <div className="labGoals">
              {current.items.map((i, j) => (
                <div key={i.instanceId}>
                  <small>
                    {armor[j]} · {i.location}
                  </small>
                  <strong>{i.name}</strong>
                </div>
              ))}
            </div>
            <p>
              {stats
                .map(
                  (name, i) => name + ' ' + Math.min(current.totals[i], 200) + ' / ' + (p.goals?.[i] || '—'),
                )
                .join('　')}
            </p>
            {current.trimmed && <p className="warn">候选组合较多，已缩减搜索范围，此结果为近似解。</p>}
            <button className="btn" onClick={apply}>
              替换草稿中的五件护甲
            </button>
          </div>
        ) : (
          <p className="warn">
            {current.missing.length
              ? '缺少可选部位 · ' + current.missing.join('、')
              : '没有满足异域装备限制的组合。'}
          </p>
        ))}
    </section>
  )
}

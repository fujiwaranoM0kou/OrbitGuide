import { useState, useMemo, useEffect, useContext } from 'react'
import { Plus, Save, X, Trash2, Check, ArrowRight } from 'lucide-react'
import { useApp, Title, LinkBtn, Icon, Empty } from './ui'
import { type Plan, type Item, search } from './core'
import { Connection } from './Account'
import { armor, weapons, stats, fromInventory } from './ownedPlan'
const classes = ['猎人', '术士', '泰坦']
const elements = ['烈日', '虚空', '电弧', '冰影', '缚丝', '棱镜']
const skills = [
  '超能',
  '手雷',
  '近战',
  '职业技能',
  '位移技能',
  '星相 1',
  '星相 2',
  '碎片 1',
  '碎片 2',
  '碎片 3',
  '碎片 4',
  '碎片 5',
  '碎片 6',
]
const buffs = [
  ['全局武器增益', '焕光 20%', '光焰之井 25%', '自定'],
  ['目标减益', '削弱 15%', '牵引器火炮 30%', '自定'],
  ['武器激涌', '一层 10%', '二层 17%', '三层 22%', '四层 25%', '自定'],
  ['独立乘区', '武器特性', '活动修正'],
]
function fresh(): Plan {
  return {
    id: crypto.randomUUID(),
    name: '我的配装',
    role: classes[0],
    element: elements[0],
    picks: {},
    stats: armor.map(() => stats.map(() => 0)),
    base: 0,
    mods: buffs.map((g) => g.slice(1).map(() => 0)),
    note: '',
  }
}
export function result(p: Plan) {
  const bonus = p.mods.map((g, i) =>
    i === 3 ? g.reduce((n, x) => n * (1 + x / 100), 1) : 1 + Math.max(...g) / 100,
  )
  const mult = bonus.reduce((a, b) => a * b, 1)
  return { bonus, mult, hit: Math.round(p.base * mult) }
}
export function Workshop() {
  const { atlas, save, data, toast } = useApp()
  const [p, update] = useState<Plan>(() => data.plans[0] || fresh())
  const [slot, pick] = useState(''),
    [q, text] = useState('')
  const [del, confirm] = useState(false)
  const [tab, setTab] = useState('装备与技能')
  const { bonus, mult, hit } = result(p)
  const patch = (changes: Partial<Plan>) => {
    update({ ...p, ...changes })
    confirm(false)
  }
  const lookup = useMemo(() => new Map(atlas.map((t) => [t.id, t])), [atlas])
  const {
    state: { profile },
  } = useContext(Connection)
  const [priority, setPriority] = useState(stats[0])
  const role = profile?.characters.find((c) => c.id === profile.characterId)?.role
  function importGear(optimize: boolean) {
    if (!profile) return
    try {
      const {
        picks,
        stats: values,
        missing,
      } = fromInventory(p, profile, lookup, optimize ? priority : undefined)
      patch({ picks, stats: values })
      setTab('护甲属性')
      toast(
        missing
          ? '已导入，' + missing + ' 个部位的装备或属性未匹配，留空待补。'
          : '已更新本地草稿，游戏中的装备保持原样。',
      )
    } catch (e) {
      toast(e instanceof Error ? e.message : '无法导入装备')
    }
  }
  function replacePiece(name: string, id: string) {
    patch({
      picks: { ...p.picks, [name]: id },
      stats: p.stats.map((row, i) => (armor[i] === name && p.picks[name] !== id ? stats.map(() => 0) : row)),
    })
  }
  const isWeapon = weapons.includes(slot),
    isArmor = armor.includes(slot)
  const group = isWeapon ? weapons : isArmor ? armor : skills
  const options = useMemo(() => {
    if (!slot) return []
    const tag =
      slot === '职业物品' ? ['猎人披风', '术士臂环', '泰坦印记'][classes.indexOf(p.role)] : slot.split(' ')[0]
    const valid = atlas.filter(
      (t) =>
        t.category === (isWeapon ? '武器' : isArmor ? '装备' : '技能') &&
        (isWeapon || isArmor ? t.tags.includes(tag) : t.tags[0] === tag) &&
        (isWeapon || t.tags.includes(p.role) || t.tags.includes('通用')) &&
        (isWeapon ||
          (isArmor
            ? !t.tags.includes('棱镜') || p.element === '棱镜'
            : ['职业技能', '位移技能'].includes(tag)
              ? t.tags.includes(p.element)
              : t.tags[2] === p.element)),
    )
    return search(valid, q, data.favs, 100)
  }, [slot, atlas, q, p.role, p.element])
  function equip(t: Item) {
    const others = group.filter((s) => s !== slot).map((s) => lookup.get(p.picks[s]))
    if (others.includes(t)) return toast('已在其他栏位装备')
    if ((isWeapon || isArmor) && t.tags.includes('异域') && others.some((t) => t?.tags.includes('异域')))
      return toast('只能各装备一件异域武器和异域护甲')
    replacePiece(slot, t.id)
    pick('')
  }
  function slots(names: string[]) {
    return (
      <div className="slots">
        {names.map((s) => {
          const t = lookup.get(p.picks[s])
          return (
            <div className="entry" key={s}>
              <button
                onClick={() => {
                  pick(s)
                  text('')
                }}
              >
                {t ? (
                  <Icon item={t} />
                ) : (
                  <div className="thumb">
                    <Plus size={19} />
                  </div>
                )}
                <div className="grow">
                  <small>{s}</small>
                  <strong>{t ? t.title : '选择' + s}</strong>
                </div>
              </button>
              {t && (
                <button className="icon" onClick={() => replacePiece(s, '')}>
                  <X size={15} />
                </button>
              )}
            </div>
          )
        })}
      </div>
    )
  }
  async function store() {
    if (!p.name.trim()) return toast('请填写方案名')
    await save('plans', [p, ...data.plans.filter((t) => t.id !== p.id)])
    toast('已保存到本机')
  }
  useEffect(() => {
    function esc(e: KeyboardEvent) {
      if (e.key === 'Escape') pick('')
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])
  return (
    <div className="lab">
      <Title page="lab" description="挑选装备、汇总护甲属性，估算普通 PvE 目标的单次武器伤害。">
        <div className="actions">
          <button
            className="btn"
            onClick={() => {
              update(fresh())
              confirm(false)
            }}
          >
            <Plus size={16} />
            新方案
          </button>
          <button className="primary" onClick={store}>
            <Save size={15} />
            保存
          </button>
        </div>
      </Title>
      <div className="workrow">
        <select
          aria-label="切换方案"
          value={p.id}
          onChange={(e) => {
            update(data.plans.find((t) => t.id === e.target.value) || fresh())
            confirm(false)
          }}
        >
          {!data.plans.some((t) => t.id === p.id) && <option value={p.id}>未保存</option>}
          {data.plans.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <input
          aria-label="方案名"
          maxLength={40}
          className="grow"
          value={p.name}
          onChange={(e) => patch({ name: e.target.value })}
        />
        <select
          aria-label="职业"
          value={p.role}
          onChange={(e) =>
            patch({
              role: e.target.value,
              picks: Object.fromEntries(weapons.map((k) => [k, p.picks[k]])),
              stats: fresh().stats,
            })
          }
        >
          {classes.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <select
          aria-label="元素"
          value={p.element}
          onChange={(e) =>
            patch({
              element: e.target.value,
              stats: p.stats.map((row, i) =>
                lookup.get(p.picks[armor[i]])?.tags.includes('棱镜') ? stats.map(() => 0) : row,
              ),
              picks: Object.fromEntries(
                [...weapons, ...armor]
                  .filter((k) => !lookup.get(p.picks[k])?.tags.includes('棱镜'))
                  .map((k) => [k, p.picks[k]]),
              ),
            })
          }
        >
          {elements.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        {data.plans.some((t) => t.id === p.id) && (
          <button
            className="icon danger"
            title="删除方案"
            onClick={async () => {
              if (!del) {
                confirm(true)
                return
              }
              const list = data.plans.filter((t) => t.id !== p.id)
              await save('plans', list)
              update(list[0] || fresh())
              confirm(false)
            }}
          >
            {del ? <Check size={16} /> : <Trash2 size={16} />}
          </button>
        )}
      </div>
      {role && (
        <section className="gear-sync">
          <div className="actions">
            <strong>当前守护者 · {role}</strong>
            {role === p.role && (
              <>
                <button className="btn" onClick={() => importGear(false)}>
                  导入当前装备
                </button>
                <select aria-label="优先属性" value={priority} onChange={(e) => setPriority(e.target.value)}>
                  {stats.map((s) => (
                    <option key={s} value={s}>
                      {s}优先
                    </option>
                  ))}
                </select>
                <button className="btn" onClick={() => importGear(true)}>
                  从库存搭配护甲
                </button>
              </>
            )}
          </div>
          <small>
            {role !== p.role
              ? '将方案职业切换为' + role + '，即可使用当前穿戴与仓库库存。'
              : '导入会替换草稿中的武器和护甲，保留技能。自动搭配只替换护甲，按当前角色和仓库里可匹配的装备计算，最多一件异域。缺失点数按 0 计。'}
          </small>
        </section>
      )}
      <div className="chips">
        {['装备与技能', '护甲属性', '增益模拟'].map((n) => (
          <button key={n} className={n === tab ? 'active' : ''} onClick={() => setTab(n)}>
            {n}
          </button>
        ))}
      </div>
      <div className="enter" key={tab}>
        {tab === '装备与技能' ? (
          <>
            <p>
              按职业和分支筛选图鉴。切换职业会清空护甲、属性和技能，切换分支会清空技能和棱镜专属物品。碎片预留六格，实际可用槽位请按所选星相确认。
            </p>
            <h2>武器</h2>
            {slots(weapons)}
            <h2>护甲</h2>
            {slots(armor)}
            <h2>技能草案</h2>
            {slots(skills)}
            <h2>循环与模组笔记</h2>
            <textarea
              rows={4}
              placeholder="记录技能循环、模组、替代品…"
              value={p.note}
              onChange={(e) => patch({ note: e.target.value })}
            />
          </>
        ) : tab === '护甲属性' ? (
          <>
            <p>
              可逐件录入或核对导入的装备属性。这里只汇总护甲，未计入技能与活动修正，每项按 200
              封顶。更换部件后请核对数值。
            </p>
            <div className="sheet">
              <div>
                <b>部位</b>
                {stats.map((k) => (
                  <b key={k}>{k}</b>
                ))}
              </div>
              {armor.map((name, i) => (
                <div key={i}>
                  <span>{lookup.get(p.picks[name])?.title || name}</span>
                  {stats.map((k, j) => (
                    <input
                      key={k}
                      aria-label={name + k}
                      type="number"
                      min={0}
                      max={200}
                      value={p.stats[i][j] || ''}
                      placeholder="0"
                      onChange={(e) => {
                        const v = structuredClone(p.stats)
                        v[i][j] = Math.max(0, Math.min(200, Math.floor(Number(e.target.value))))
                        patch({ stats: v })
                      }}
                    />
                  ))}
                </div>
              ))}
              <div>
                <b>有效点数</b>
                {stats.map((_, j) => {
                  const v = p.stats.reduce((n, r) => n + r[j], 0)
                  return (
                    <strong key={j}>
                      {Math.min(200, v)}
                      {v > 200 && <small> 溢出 {v - 200}</small>}
                    </strong>
                  )
                })}
              </div>
            </div>
            <LinkBtn url="https://help.bungie.net/hc/en-us/articles/47117806971796--12-Creating-a-Good-Build">
              Bungie 配装指南
            </LinkBtn>
          </>
        ) : (
          <>
            <div className="calc">
              <label>
                基础单发伤害
                <input
                  aria-label="基础单发伤害"
                  type="number"
                  min={0}
                  value={p.base || ''}
                  onChange={(e) => patch({ base: Math.max(0, Math.min(1e9, Number(e.target.value))) })}
                />
              </label>
              <ArrowRight />
              <div>
                <small>预计单发伤害</small>
                <h1>{hit.toLocaleString()}</h1>
              </div>
              <b>× {Number(mult.toFixed(5))}</b>
            </div>
            <p>
              请输入同目标、同条件下未加成的实测伤害。前三组各取最高值，各组相乘。只计算你点选或填入的百分比，未自动推断装备触发、勇士特例、光等与持续时间。
            </p>
            {buffs.map(([label, ...opts], i) => (
              <div className="buff" key={i}>
                <h3>
                  {label}
                  <small> × {Number(bonus[i].toFixed(4))}</small>
                </h3>
                <div className="workrow">
                  {opts.map((s, j) => {
                    const v = p.mods[i][j],
                      num = parseInt(s.split(' ').at(-1)!),
                      apply = (val: number) => {
                        const m = structuredClone(p.mods)
                        m[i][j] = val
                        patch({ mods: m })
                      }
                    return isNaN(num) ? (
                      <label key={s}>
                        {s}{' '}
                        <input
                          type="number"
                          aria-label={label + s}
                          max={500}
                          min={0}
                          value={v || ''}
                          placeholder="0"
                          onChange={(e) => apply(Math.max(0, Math.min(500, Number(e.target.value))))}
                        />
                        %
                      </label>
                    ) : (
                      <button
                        aria-pressed={!!v}
                        key={s}
                        className={'btn ' + (v ? 'selected' : '')}
                        onClick={() => apply(v ? 0 : num)}
                      >
                        {s}
                        {!!v && v < Math.max(...p.mods[i]) ? ' · 被覆盖' : ''}
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
            <LinkBtn url="https://hypernatrema.com/destiny/techs/damage-and-buff-stacking">
              武器增益叠加参考 · 9.7.0
            </LinkBtn>
          </>
        )}
      </div>
      {slot && (
        <div className="shade" onMouseDown={(e) => e.target === e.currentTarget && pick('')}>
          <div className="modal picker">
            <div className="split">
              <h2>选择{slot}</h2>
              <button className="icon" onClick={() => pick('')}>
                <X size={17} />
              </button>
            </div>
            <input
              placeholder="名字、拼音、缩写或标签"
              value={q}
              autoFocus
              onChange={(e) => text(e.target.value)}
            />
            {options.length === 0 && <Empty>该条件下没有匹配的条目</Empty>}
            {options.map((t) => (
              <button key={t.id} className="rowbtn" onClick={() => equip(t)}>
                <Icon item={t} />
                <div className="grow">
                  <strong>{t.title}</strong>
                  <small>{t.tags.join(' · ')}</small>
                </div>
                <Plus size={16} />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

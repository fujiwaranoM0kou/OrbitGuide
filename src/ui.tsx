import { createContext, useContext, useState, type ReactNode, type CSSProperties } from 'react'
import {
  ArrowUpRight,
  Bookmark,
  ChevronRight,
  Check,
  BookOpen,
  Orbit,
  Gem,
  Crosshair,
  Shield,
  Flame,
  Skull,
  Component,
  Layers,
  Video,
} from 'lucide-react'
import { type Data, type Item, type MarketState, type Shop, art, category, external, names } from './core'
export type Ctx = {
  data: Data
  mini: boolean
  all: Item[]
  atlas: Item[]
  guides: Item[]
  shops: Shop[]
  market: MarketState
  refresh: () => void
  page: string
  shop: string
  shopQuery: string
  setShop: (s: string) => void
  nav: (s: string) => void
  open: (item: Item, itemHash?: number) => void
  edit: (t?: Item) => void
  overlay: (id?: string) => void
  save: <K extends keyof Data>(k: K, v: Data[K]) => Promise<void>
  toast: (t: string) => void
  keyError: string
  step: number
  setStep: (i: number) => void
  back: () => void
}
export const AppCtx = createContext<Ctx>(null!)
export const useApp = () => useContext(AppCtx)
export function Cover({ n = 0 }: { n?: number | string }) {
  const key =
    typeof n === 'number'
      ? ['', 'hunter', 'vault', 'warlock', 'prophecy', 'xur', 'eververse', 'titan', 'story'][n]
      : n
  return (
    <div className={'cover cover-' + (key || 'main')} aria-hidden="true">
      <img
        src={key ? './art/' + key + '.jpg' : './banner.jpg'}
        alt=""
        onError={(e) => {
          e.currentTarget.style.visibility = 'hidden'
        }}
      />
    </div>
  )
}
export function Keys({ value }: { value: string }) {
  return (
    <span className="keys">
      {value.split('+').map((k) => (
        <kbd key={k}>{k}</kbd>
      ))}
    </span>
  )
}
export function LinkBtn({ url, children }: { url: string; children: ReactNode }) {
  return (
    <button type="button" className="link" onClick={() => external(url)}>
      {children}
      <ArrowUpRight size={15} />
    </button>
  )
}
export function Title({
  page,
  description,
  children,
}: {
  page: string
  description?: string
  children?: ReactNode
}) {
  return (
    <div className="title">
      <div>
        <h1>{names[page] || page}</h1>
        {description && <p>{description}</p>}
      </div>
      {children}
    </div>
  )
}
export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="empty">
      <Orbit size={32} />
      {children}
    </div>
  )
}
export function Icon({ item }: { item: Item }) {
  const [failed, fail] = useState(false)
  const G =
    (
      { 武器: Crosshair, 装备: Shield, 技能: Flame, 敌人: Skull, 模组: Component, 词条: Layers } as Record<
        string,
        typeof Gem
      >
    )[item.category] || (item.kind ? BookOpen : Gem)
  return (
    <div className={'thumb ' + (item.tags.includes('异域') ? 'gold' : '')}>
      <G size={21} />
      {item.icon && !failed ? (
        <img src={item.icon} alt="" loading="lazy" onError={() => fail(true)} />
      ) : item.kind ? (
        <Cover n={art(item)} />
      ) : null}
    </div>
  )
}
export function Favorite({ item: t, show = false }: { item: Item; show?: boolean }) {
  const { save, data } = useApp()
  const on = data.favs.includes(t.id)
  return (
    <button
      className={'mark ' + (on ? 'marked ' : '') + (show ? 'btn' : 'icon')}
      title={on ? '取消收藏' : '收藏'}
      aria-pressed={on}
      onClick={(e) => {
        e.stopPropagation()
        void save('favs', on ? data.favs.filter((i) => i !== t.id) : [t.id, ...data.favs])
      }}
    >
      <Bookmark size={17} fill={on ? 'currentColor' : 'none'} />
      {show && (on ? '已收藏' : '收藏')}
    </button>
  )
}
export function Row({ t, selected = false, idx }: { t: Item; selected?: boolean; idx?: number }) {
  const { open } = useApp()
  return (
    <button data-row={idx} className={'rowbtn ' + (selected ? 'hi' : '')} onClick={() => open(t)}>
      <Icon item={t} />
      <div className="grow">
        <strong>{t.title}</strong>
        <small>
          {category(t)} · {t.summary || t.tags.join(' · ')}
        </small>
      </div>
      <ChevronRight size={16} />
    </button>
  )
}
export function Card({ t, i = 0 }: { t: Item; i?: number }) {
  const { open, data } = useApp()
  return (
    <article className="card enter" style={{ '--i': Math.min(i, 6) } as CSSProperties}>
      <button onClick={() => open(t)} className="cardface">
        <div className="visual">
          <Cover n={art(t)} />
          <span className="badge">{category(t)}</span>
          {t.videos?.length ? (
            <span className="hasvideo">
              <Video size={14} />
            </span>
          ) : null}
        </div>
        <div className="copy">
          <h3 title={t.title}>{t.title}</h3>
          {t.sourceName && (
            <small className="byline">{[t.author, t.sourceName].filter(Boolean).join(' · ')}</small>
          )}
          <div className="muted meta">
            {t.published && <span>{t.published}</span>}
            {t.sourceTier && <span className="tier-source">原作 {t.sourceTier}</span>}
            {data.tiers[t.id] && <span className="tier-mark">我的 {data.tiers[t.id]}</span>}
            {data.done.includes(t.id) && <Check size={16} />}
          </div>
        </div>
      </button>
      <Favorite item={t} />
    </article>
  )
}
export function Chips({ arr, chosen, set }: { arr: string[]; chosen: string; set: (s: string) => void }) {
  return (
    <div className="chips">
      {['全部', ...arr.filter((x) => x !== '全部')].map((c) => (
        <button key={c} className={chosen === c ? 'active' : ''} onClick={() => set(c)}>
          {c}
        </button>
      ))}
    </div>
  )
}

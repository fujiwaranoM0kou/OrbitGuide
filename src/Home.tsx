import { useEffect, useState, useContext } from 'react'
import { Connection } from './Account'
import {
  ChevronRight,
  ChevronLeft,
  ArrowRight,
  Sparkles,
  Clock3,
  CalendarDays,
  Compass,
  RefreshCw,
  ArrowUpRight,
  Timer,
  Star,
  BookOpen,
} from 'lucide-react'
import { type Shop, remaining, findGuide } from './core'
import { useApp, Cover, Card, Title, Icon, Chips, Empty, LinkBtn } from './ui'

export function TimerText({ end }: { end: string }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const h = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(h)
  }, [])
  return <span className="numeric">{remaining(end)}</span>
}
const labels: Record<string, string> = {
  live: '已更新',
  scheduled: '待抵达',
  stale: '已过期',
  unavailable: '暂不可用',
}
const shopTitle: Record<string, string> = { xur: '玖的使者 · 仄', eververse: '永恒之诗', weekly: '高塔周选' }
const shopCover: Record<string, number> = { xur: 5, eververse: 6, weekly: 8 }
function Rotation({ id }: { id: string }) {
  const { shops, market, nav, setShop } = useApp()
  const { state: session } = useContext(Connection)
  const s = shops.find((i) => i.id === id)
  const live = s?.status === 'live'
  return (
    <button
      className={'rotation ' + id}
      onClick={() => {
        setShop(id)
        nav('shop')
      }}
    >
      <Cover n={shopCover[id]} />
      <div>
        <span className={'status ' + (live ? 'live' : '')}>
          <i />
          {live
            ? id === 'xur'
              ? '正在高塔'
              : '在售中'
            : s
              ? labels[s.status]
              : !session.signed
                ? '请登录'
                : market.busy
                  ? '同步中'
                  : market.error
                    ? '暂不可用'
                    : '暂无商品'}
        </span>
        <h3>{shopTitle[id]}</h3>
        <div className="meta">
          <Clock3 size={13} />
          {s && (live || s.status === 'scheduled') ? (
            <>
              {live ? (id === 'xur' ? '离开' : '刷新') : '抵达'} <TimerText end={s.expiresAt} />
            </>
          ) : (
            <span>查看轮换详情</span>
          )}
        </div>
      </div>
      <ChevronRight size={18} />
    </button>
  )
}
const slides = [
  [
    'new-light',
    '新手入门',
    '守护者，从这里启程',
    '从中文作者的入坑指南开始，收藏你需要的攻略。',
    '查看入门攻略',
    0,
  ],
  ['vault-of-glass', '突袭 · 玻璃宝库', '玻璃宝库', '浏览玻璃宝库的图文与视频攻略。', '查看原作', 2],
  ['prophecy', '地牢 · 预言', '预言', '查看地牢实战视频与图文指南。', '查看原作', 4],
] as const
import { AgendaStrip } from './Agenda'
export function Home() {
  const [slide, go] = useState(0)
  const [id, tag, title, desc, cta, n] = slides[slide]
  const { guides, nav, open, data, refresh, market } = useApp()
  const item = (topic: string) => findGuide(guides, topic, data.tiers)
  const top = ['新手', '剧情', '突袭', '地牢', '异域任务', '先锋']
    .map((c) => guides.find((t) => t.category === c && t.sourceName))
    .filter((t) => !!t)
  const learn = guides.filter((t) => !t.id.startsWith('u-') && ['新手', '剧情'].includes(t.category))
  const done = learn.filter((t) => data.done.includes(t.id))
  return (
    <div className="home">
      <section className="hero">
        <div key={slide} className="banner">
          <Cover n={n} />
        </div>
        <div className="intro" key={id}>
          <span className="eyebrow">
            <Sparkles size={16} />
            {tag}
          </span>
          <h1>{title}</h1>
          <p>{desc}</p>
          <div className="jrActions">
            {slide === 0 && (
              <button className="primary" onClick={() => nav('journey')}>
                我的成长路线
                <ArrowRight size={17} />
              </button>
            )}
            <button
              className={slide === 0 ? 'btn' : 'primary'}
              onClick={() => (item(id) ? open(item(id)!) : nav('guide'))}
            >
              {cta}
              {slide !== 0 && <ArrowRight size={17} />}
            </button>
          </div>
        </div>
        <div className="pager">
          {slides.map((s, i) => (
            <button key={i} className={i === slide ? 'on' : ''} aria-label={s[1]} onClick={() => go(i)} />
          ))}
        </div>
        <div className="arrows">
          <button className="icon" title="上一个" onClick={() => go((slide + 2) % 3)}>
            <ChevronLeft size={18} />
          </button>
          <button className="icon" title="下一个" onClick={() => go((slide + 1) % 3)}>
            <ChevronRight size={18} />
          </button>
        </div>
      </section>
      <AgendaStrip />
      <div className="homegrid">
        <div>
          <div className="sectionTitle">
            <h2>
              <Compass />
              分类新作
            </h2>
            <button className="more" onClick={() => nav('guide')}>
              全部攻略
              <ChevronRight size={15} />
            </button>
          </div>
          <div className="cards">
            {top.map((t, i) => (
              <Card key={t.id} t={t} i={i} />
            ))}
          </div>
        </div>
        <div className="rail">
          <div className="sectionTitle">
            <h2>
              <CalendarDays />
              当前轮换
            </h2>
            <button
              title="刷新清单"
              aria-label="刷新清单"
              className="icon"
              onClick={refresh}
              disabled={market.busy}
            >
              <RefreshCw size={16} className={market.busy ? 'spin' : ''} />
            </button>
          </div>
          <Rotation id="xur" />
          <Rotation id="eververse" />
          <button className="weekly" onClick={() => nav('weekly')}>
            <div className="weekIcon">
              <Star size={16} />
            </div>
            高塔周选<span className="muted">艾达与萨瓦拉</span>
            <ChevronRight size={15} />
          </button>
          {learn.length > 0 && (
            <button className="journey" onClick={() => nav('journey')}>
              <h3>
                <BookOpen size={18} />
                新手旅程
                <small>
                  {done.length} / {learn.length}
                </small>
              </h3>
              <div className="track">
                <div style={{ width: (done.length / learn.length) * 100 + '%' }} />
              </div>
              <small>
                {done.length === learn.length
                  ? '全部读完，再次回顾'
                  : '下一篇 · ' + learn.find((t) => !data.done.includes(t.id))?.title}
              </small>
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
export function MarketPage() {
  const { shop, shopQuery, setShop, market, refresh, shops } = useApp()
  const { state: session } = useContext(Connection)
  const s = shops.find((v) => v.id === shop)
  return (
    <>
      <Title
        page="shop"
        description={
          s?.asOf
            ? 'Bungie 角色商店 · 更新于 ' + new Date(s.asOf).toLocaleString('zh-CN')
            : '仅展示当前角色从 Bungie 获取的在售内容。'
        }
      >
        <button disabled={market.busy || !session.signed} className="btn" onClick={refresh}>
          <RefreshCw size={16} className={market.busy ? 'spin' : ''} />
          刷新
        </button>
      </Title>
      <div className="chips">
        {Object.keys(shopTitle).map((k) => (
          <button key={k} className={shop === k ? 'active' : ''} onClick={() => setShop(k)}>
            {shopTitle[k]}
          </button>
        ))}
      </div>
      {session.signed && market.error && <p className="warn">{market.error}</p>}
      {(session.cached || market.cached) && s && (
        <p className="warn">库存快照 · 仅显示上次同步时仍未过期的商品，当前购买资格请在游戏内核对。</p>
      )}
      {s && (session.signed || session.cached) ? (
        <Inventory key={shop + shopQuery + String(!!s.official)} shop={s} />
      ) : (
        <Empty>
          {!session.signed
            ? '请登录后查看角色商店。'
            : market.busy
              ? '正在读取 Bungie 角色商店…'
              : market.error
                ? '未能读取商店。'
                : '当前角色没有该商店的在售数据。'}
          {!session.signed && <LoginLink />}
        </Empty>
      )}
    </>
  )
}
function LoginLink() {
  const { mini, nav } = useApp()
  return mini ? (
    <span>请在主窗口打开「我的守护者」</span>
  ) : (
    <button className="primary" onClick={() => nav('guardian')}>
      连接 Bungie
    </button>
  )
}
function Inventory({ shop: s }: { shop: Shop }) {
  const [filter, set] = useState('全部')
  const opts =
    s.id === 'eververse'
      ? ['光尘', '银币']
      : s.id === 'weekly'
        ? ['艾达-1', '萨瓦拉']
        : ['异域', '传说', '猎人', '术士', '泰坦', '催化']
  const { atlas, open, shopQuery } = useApp()
  const [q, query] = useState(shopQuery)
  const items = s.items.filter(
    (t) =>
      (filter === '全部' || [t.type, t.tier, t.cost, t.name].join().includes(filter)) &&
      [t.name, t.nameEn, t.type, ...(t.perks || [])].join().toLowerCase().includes(q.toLowerCase()),
  )
  return (
    <>
      <div className="shopBanner enter">
        <Cover n={s.id} />
        <div>
          <h2>
            {s.name}
            <span className={'status ' + s.status}>
              <i />
              {labels[s.status]}
            </span>
          </h2>
          <p>{s.note}</p>
          {['live', 'scheduled'].includes(s.status) && (
            <div className="meta">
              <Timer size={16} />
              {s.status === 'scheduled' ? '距离抵达' : s.id === 'xur' ? '距离离开' : '距离刷新'}
              <TimerText end={s.expiresAt} />
            </div>
          )}
        </div>
      </div>
      <div className="split source">
        <small>当前角色 · 价格、资格与持有数量来自 Bungie。</small>
        <LinkBtn url={s.source}>{s.sourceName}</LinkBtn>
      </div>
      {s.items.length > 0 && (
        <>
          <div className="split wrap">
            <Chips arr={opts} chosen={filter} set={set} />
            <input
              className="filter"
              placeholder="筛选商品"
              value={q}
              onChange={(e) => query(e.target.value)}
            />
          </div>
          <div className="catalog">
            {items.map((t, i) => (
              <button
                key={i}
                className="goods"
                disabled={!t.atlasId}
                title={t.atlasId ? '查看图鉴' : undefined}
                onClick={() => {
                  const entry = atlas.find((row) => row.id === t.atlasId)
                  if (entry) open(entry)
                }}
              >
                <Icon
                  item={{
                    title: t.name,
                    tags: [t.tier || ''],
                    category: '商品',
                    id: '',
                    summary: '',
                    icon: t.icon,
                  }}
                />
                <div className="grow">
                  <strong>{t.name}</strong>
                  <small>{t.type}</small>
                  {t.owned && (
                    <div className="owned-status">已持有{t.ownedCount ? ' × ' + t.ownedCount : ''}</div>
                  )}
                  <span className="cost">
                    {t.cost || '未返回价格'} {t.atlasId && <ArrowUpRight size={13} />}
                  </span>
                </div>
                {!!t.perks?.length && <p className="owned-perks">{t.perks.join(' · ')}</p>}
                {t.purchase && (
                  <p className={t.canPurchase === false ? 'warn' : 'owned-status'}>{t.purchase}</p>
                )}
                {t.description && <p>{t.description}</p>}
              </button>
            ))}
          </div>
          {!items.length && <Empty>没有符合条件的商品</Empty>}
        </>
      )}
    </>
  )
}

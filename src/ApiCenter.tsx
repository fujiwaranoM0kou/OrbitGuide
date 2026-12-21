import { useEffect, useContext, useState, type FormEvent } from 'react'
import { BookOpen, Database, Search, ArrowUpRight } from 'lucide-react'
import { rpc } from './core'
import { Title, Empty, LinkBtn, useApp } from './ui'
import { Connection } from './Account'

type Param = { name: string; type: string; kind: string; required: boolean }
type Operation = {
  id: string
  path: string
  method: string
  params: Param[]
  read: boolean
  scopes: string[]
}
type Directory = { operations: Operation[]; version: string }
const groupNames: Record<string, string> = {
  Destiny2: '命运 2',
  App: '应用',
  User: '用户',
  GroupV2: '公会',
  Content: '资讯',
  Forum: '论坛',
  Tokens: '奖励',
  CommunityContent: '社区创作',
  Trending: '热门',
  Fireteam: '火力战队',
  Social: '好友',
  '': '平台',
}
const names: Record<string, string> = {
  SearchByGlobalNamePost: '按名称前缀查找玩家',
  GroupSearch: '查找公会',
  GetGroupByNameV2: '按名称查找公会',
  GetRecommendedGroups: '推荐公会',
  GetRecruitmentThreadSummaries: '招募帖摘要',
  GetDestinyManifest: '版本与定义清单',
  GetDestinyEntityDefinition: '查询单个定义',
  SearchDestinyPlayerByBungieName: '按 Bungie 名查找玩家',
  GetLinkedProfiles: '跨平台存档',
  GetProfile: '角色与库存',
  GetCharacter: '角色详情',
  GetClanWeeklyRewardState: '公会周奖励',
  GetClanBannerSource: '公会旗帜素材',
  GetItem: '装备实例',
  GetVendors: '角色商店',
  GetVendor: '单个商人',
  GetPublicVendors: '公共商店',
  GetCollectibleNodeDetails: '收藏节点',
  GetPostGameCarnageReport: '战报',
  GetHistoricalStatsDefinition: '战绩字段',
  GetClanLeaderboards: '公会排行榜',
  GetClanAggregateStats: '公会统计',
  GetLeaderboards: '排行榜',
  GetLeaderboardsForCharacter: '角色排行',
  SearchDestinyEntities: '图鉴在线搜索',
  GetHistoricalStats: '角色战绩',
  GetHistoricalStatsForAccount: '账号战绩',
  GetActivityHistory: '近期活动',
  GetUniqueWeaponHistory: '武器统计',
  GetDestinyAggregateActivityStats: '活动统计',
  GetPublicMilestoneContent: '里程碑详情',
  GetPublicMilestones: '当前里程碑',
  GetGlobalAlerts: '官方公告',
  GetCommonSettings: '平台设置',
  GetFriendList: '好友列表',
  GetMembershipDataForCurrentUser: '我的平台账号',
  GetGroupsForMember: '加入的公会',
  RssNewsArticles: '官方资讯',
  GetAvailableLocales: '语言支持',
  GetMembersOfGroup: '公会成员',
  GetBungieRewardsList: '棒鸡奖励',
  GetGroup: '公会资料',
}
function operationName(o: Operation) {
  return o.id.split('.')[1]
}
const editable = [
  'TransferItem',
  'PullFromPostmaster',
  'EquipItem',
  'EquipLoadout',
  'SetItemLockState',
  'SetQuestTrackedState',
  'EquipItems',
]
function Query({ op }: { op: Operation }) {
  const { state } = useContext(Connection)
  const { nav } = useApp()
  const member = state.accounts?.find((m) => m.id === state.selected)
  const [error, fail] = useState(''),
    [data, show] = useState(''),
    [busy, wait] = useState(false)
  const name = operationName(op)
  const component = (
    {
      GetProfile: '100,200,204',
      GetCharacter: '200,201,204,205',
      GetVendors: '400,402',
      GetVendor: '400,402',
      GetPublicVendors: '400,402',
      GetItem: '300,302,304,305',
      GetCollectibleNodeDetails: '800',
    } as Record<string, string>
  )[name]
  const defaults: Record<string, string | undefined> = {
    membershipType: member?.type.toString(),
    destinyMembershipId: member?.id,
    characterId: state.profile?.characterId,
    ...(op.id.startsWith('Destiny2.') ? { membershipId: member?.id } : {}),
    components: component,
    activityId: state.history?.[0]?.instanceId,
    page: '0',
    currentpage: '1',
    count: '25',
    locale: 'zh-chs',
    ...(name === 'SearchDestinyEntities' ? { type: 'DestinyInventoryItemDefinition' } : {}),
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!op.read || busy) return
    const arg = Object.fromEntries(new FormData(e.currentTarget))
    show('')
    fail('')
    wait(true)
    try {
      const r = await rpc('api', { action: op.id, arg })
      if (r?.error) fail(r.error)
      else if (typeof r?.data === 'string') show(r.data)
      else fail('请通过 Windows 桌面客户端查询。')
    } catch {
      fail('查询未完成，请检查连接。')
    } finally {
      wait(false)
    }
  }
  return (
    <form className="panel query-card" onSubmit={submit}>
      <div className="eyebrow">
        <Database size={16} />
        {op.method}　·　{op.read ? '数据查询' : editable.includes(name) ? '装备操作' : '接口文档'}
      </div>
      <h2>{names[name] || name}</h2>
      <code>{op.path}</code>
      <LinkBtn
        url={
          'https://bungie-net.github.io/multi/operation_' +
          op.method.toLowerCase() +
          '_' +
          op.id.replace('.', '-') +
          '.html'
        }
      >
        查看官方文档
      </LinkBtn>
      {op.scopes.length > 0 && <p>所需权限　{op.scopes.join('、')}</p>}
      {op.read ? (
        <>
          <div className="api-fields">
            {op.params.map((p) => (
              <label key={p.name}>
                <span>
                  {p.name}
                  {p.required ? ' *' : ''}
                </span>
                <input
                  name={p.name}
                  aria-label={p.name}
                  required={p.required}
                  autoComplete="off"
                  defaultValue={defaults[p.name] || ''}
                  placeholder={
                    p.type === 'array'
                      ? '多个值用英文逗号分开'
                      : p.type === 'integer'
                        ? '整数'
                        : p.type === 'boolean'
                          ? 'true / false'
                          : ''
                  }
                />
              </label>
            ))}
          </div>
          <button className="primary" disabled={busy}>
            {busy ? '查询中…' : '向 Bungie 查询'}
            <ArrowUpRight size={15} />
          </button>
          {error && (
            <p role="alert" className="warn">
              {error}
            </p>
          )}
          {data && (
            <>
              <p>本次响应 · 仅保留在当前页面</p>
              <pre>{data}</pre>
            </>
          )}
        </>
      ) : editable.includes(name) ? (
        <>
          <p>请先选择游戏内物品或配装。确认窗口会显示目标账号和具体操作。</p>
          <button type="button" className="btn" onClick={() => nav('guardian')}>
            打开我的守护者
          </button>
        </>
      ) : (
        <p>此接口仅提供官方文档，不在星轨内执行。</p>
      )}
    </form>
  )
}
export function ApiCenter() {
  const [book, set] = useState<Directory>(),
    [err, fail] = useState('')
  const [group, change] = useState('Destiny2'),
    [term, filter] = useState(''),
    [id, select] = useState('Destiny2.GetDestinyManifest')
  const [readOnly, mode] = useState(true)
  useEffect(() => {
    fetch('./bungie-api.json')
      .then((r) => r.json())
      .then(set)
      .catch(() => fail('接口目录加载失败，请检查安装文件。'))
  }, [])
  if (!book) return <Empty>{err || '正在读取接口目录…'}</Empty>
  const rows = book.operations.filter(
    (o) =>
      (group === 'all' || o.id.startsWith(group + '.')) &&
      (!readOnly || o.read) &&
      [o.id, o.path, names[operationName(o)]].join(' ').toLowerCase().includes(term.trim().toLowerCase()),
  )
  const op = rows.find((o) => o.id === id) || rows[0]
  return (
    <div className="api-page">
      <Title
        page="api"
        description={
          'Bungie OpenAPI ' +
          book.version +
          ' · 收录 ' +
          book.operations.length +
          ' 项，其中 ' +
          book.operations.filter((o) => o.read).length +
          ' 项支持查询。权限与可用性以官方回复为准。'
        }
      >
        <LinkBtn url="https://github.com/Bungie-net/api">
          <BookOpen size={16} />
          官方接口规范
        </LinkBtn>
      </Title>
      <div className="source-controls">
        <select
          aria-label="接口分类"
          value={group}
          onChange={(e) => {
            change(e.target.value)
            filter('')
          }}
        >
          <option value="all">全部分类</option>
          {Object.entries(groupNames).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <div className="input grow">
          <Search size={16} />
          <input value={term} onChange={(e) => filter(e.target.value)} placeholder="搜索接口名称或路径" />
        </div>
        <button className="btn" type="button" aria-pressed={readOnly} onClick={() => mode(!readOnly)}>
          {readOnly ? '仅看可查询' : '显示全部接口'} · {rows.length}
        </button>
      </div>
      {op ? (
        <div className="api-body">
          <div className="api-list">
            {rows.map((r) => (
              <button key={r.id} aria-pressed={r.id === op.id} onClick={() => select(r.id)}>
                <strong>{names[operationName(r)] || operationName(r)}</strong>
                <small>
                  {r.read ? '查询' : editable.includes(operationName(r)) ? '装备' : '文档'}　
                  {names[operationName(r)] ? operationName(r) : r.id.split('.')[0] || 'Platform'}
                </small>
              </button>
            ))}
          </div>
          <Query key={op.id} op={op} />
        </div>
      ) : (
        <Empty>当前分类下没有匹配的接口。</Empty>
      )}
    </div>
  )
}

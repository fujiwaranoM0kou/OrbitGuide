import { useState, useEffect, useRef } from 'react'
import {
  Activity,
  ShieldCheck,
  RefreshCw,
  DatabaseBackup,
  Monitor,
  Cloud,
  CalendarClock,
  FolderOpen,
  Archive,
  RotateCcw,
  ArrowRight,
  Power,
  CheckCircle2,
  Download,
  Radio,
} from 'lucide-react'
import { rpc } from './core'
import { useApp, Title, LinkBtn } from './ui'
import './desktop.css'

type UsageEntry = {
  attempts: number
  success: number
  input: number
  output: number
  missing: number
  maxCost: number
}
type Status = {
  meter: { month: string; caps: Record<string, number>; rows: Record<string, UsageEntry> }
  version: string
  online: boolean
  checking: boolean
  game: boolean
  tray: boolean
  checked: number
  account: {
    signed: boolean
    busy: boolean
    cached: boolean
    throttle: number
    updated: string
    activity: string
    follow: boolean
    stock: number
    error: string
  }
  weekly: { enabled: boolean; running: boolean; next: number }
  prefs: Record<string, boolean>
  events: [number, string, string][]
  backups: string[]
  cache: number
  definitions: {
    current: string
    latest: string
    busy: boolean
    phase: string
    available: boolean
    progress: number
    restartRequired: boolean
    error: string
    files: number
    total: number
    bytes: number
    active: boolean
    checkedAt: string
  }
  release: { status?: string; available?: boolean }
  staged?: string
  previous?: string
}
const options = [
  ['tray', '关闭时留在托盘', '关闭主窗口后仍可使用全局快捷键，右键托盘图标可退出。'],
  ['startup', '登录 Windows 时启动', '以当前用户身份启动到系统托盘。'],
  ['notify', 'Windows 通知', '仄到来、商店轮换、授权异常和攻略任务完成时通知。'],
  ['overlay', '检测到游戏窗口时显示小窗', '根据窗口标题识别，自动打开时锁定鼠标穿透。'],
  ['backup', '每日自动备份', '星轨运行时每天保存一份，保留最近 14 份自动备份。'],
  ['updates', '启动时检查版本', '从 OrbitGuide 的 GitHub Releases 检查正式版。'],
  ['autodownload', '自动下载已验证的版本', '仅下载带 SHA-256 摘要的正式包，切换版本前仍会询问。'],
]
function when(t?: string | number) {
  return t
    ? new Date(typeof t === 'number' ? t * 1000 : t).toLocaleString('zh-CN', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '暂无记录'
}
export function Services() {
  const { nav, toast } = useApp()
  const [s, set] = useState<Status>(),
    [busy, wait] = useState(''),
    [error, fail] = useState(''),
    [name, pick] = useState('')
  const [tab, switchTab] = useState('运行状态')
  const request = useRef(0)
  async function send(action = 'state', opts: object = {}) {
    const seq = ++request.current
    if (action !== 'state') wait(action)
    try {
      const next = await rpc('services', { action, ...opts })
      if (request.current !== seq) return
      if (!next || next.error) throw Error(next?.error || '桌面服务仅在 Windows 版中提供。')
      set(next)
      fail('')
      if (action === 'backup') {
        pick(next.backups[0])
        toast('备份已创建')
      }
      if (action === 'restore') pick('')
      if (action === 'budget') toast('本月调用上限已更新')
    } catch (e) {
      if (seq === request.current) fail((e as Error).message)
    } finally {
      if (seq === request.current) wait('')
    }
  }
  useEffect(() => {
    if (busy) return
    void send()
    const id = window.setInterval(() => void send(), s?.definitions.busy ? 1200 : 15000)
    return () => clearInterval(id)
  }, [busy, s?.definitions.busy])
  const tabs = ['运行状态', '启动与通知', '备份与恢复', '应用更新', '诊断记录', '模型用量']
  return (
    <div className="svc">
      <Title page="services" description="管理本机任务、账号同步、数据副本和软件更新。">
        <button className="btn" onClick={() => send()} disabled={!!busy}>
          <RefreshCw size={15} />
          刷新状态
        </button>
      </Title>
      {error && <p className="warn">{error}</p>}
      {s && (
        <>
          <div className="svc-metrics">
            {[
              [Radio, '网络', s.online ? '已连接' : '离线'],
              [
                ShieldCheck,
                '角色资料',
                s.account.cached
                  ? '只读快照'
                  : s.account.busy
                    ? '同步中'
                    : s.account.signed
                      ? '已连接'
                      : '未登录',
              ],
              [
                CalendarClock,
                '每周攻略',
                s.weekly.running ? '检索中' : s.weekly.enabled ? when(s.weekly.next) : '已暂停',
              ],
              [DatabaseBackup, '本地备份', s.backups.length + ' 份'],
            ].map(([IconOrLabel, label, value]) => {
              const Icon = IconOrLabel as typeof Radio
              return (
                <article key={String(label)}>
                  <small>
                    <Icon size={16} />
                    {String(label)}
                  </small>
                  <strong>{String(value)}</strong>
                </article>
              )
            })}
          </div>
          <div className="svc-tabs">
            {tabs.map((v) => (
              <button key={v} className={tab === v ? 'sel' : ''} onClick={() => switchTab(v)}>
                {v}
              </button>
            ))}
          </div>
          <section className="panel">
            {tab === tabs[0] && (
              <>
                <h2>
                  <Activity />
                  同步和后台任务
                </h2>
                {s.account.error && <p className="warn">{s.account.error}</p>}
                {[
                  [
                    '我的守护者',
                    s.account.throttle
                      ? '限流等待 ' + s.account.throttle + ' 秒'
                      : '上次同步 · ' + when(s.account.updated),
                    'guardian',
                  ],
                  ['角色商店', s.account.stock + ' 个来源 · 过期商品自动隐藏', 'shop'],
                  [
                    '当前活动',
                    s.account.follow ? '上次检测 · ' + when(s.account.activity) : '自动匹配已关闭',
                    'guardian',
                  ],
                  [
                    '攻略更新与审核',
                    s.weekly.enabled ? '下次运行 · ' + when(s.weekly.next) : '暂停中',
                    'discovery',
                  ],
                  ['DIM 推荐清单', '手动与每周检查可在保险库设置', 'vault'],
                  [
                    '桌面服务',
                    (s.tray ? '托盘可用' : '托盘未启动') +
                      (s.prefs.overlay ? (s.game ? ' · 游戏窗口已检测到' : ' · 等待游戏窗口') : ''),
                    'settings',
                  ],
                ].map(([title, info, page]) => (
                  <button key={title} className="svc-row" onClick={() => nav(page)}>
                    <b>{title}</b>
                    <span>{info}</span>
                    <ArrowRight size={15} />
                  </button>
                ))}
                <div className="actions">
                  <button className="btn" onClick={() => send('check')} disabled={!!busy || s.checking}>
                    <Cloud size={16} />
                    {s.checking || busy === 'check' ? '正在检查…' : '检查在线服务'}
                  </button>
                  <button className="btn" onClick={() => rpc('exit')}>
                    <Power size={16} />
                    退出星轨
                  </button>
                </div>
              </>
            )}
            {tab === tabs[1] && (
              <>
                <h2>
                  <Monitor />
                  启动与通知
                </h2>
                {options.map(([k, title, note]) => (
                  <div className="svc-row" key={k}>
                    <div>
                      <b>{title}</b>
                      <small>{note}</small>
                    </div>
                    <button
                      aria-label={title}
                      role="switch"
                      aria-checked={!!s.prefs[k]}
                      disabled={!!busy || (k === 'autodownload' && !s.prefs.updates)}
                      className={'toggle ' + (s.prefs[k] ? 'on' : '')}
                      onClick={() => send('prefs', { key: k, value: !s.prefs[k] })}
                    >
                      <i />
                    </button>
                  </div>
                ))}
                <button disabled={!!busy || !s.tray} className="btn" onClick={() => send('notify')}>
                  发送测试通知
                </button>
              </>
            )}
            {tab === tabs[2] && (
              <>
                <h2>
                  <Archive />
                  本地备份
                </h2>
                <p>
                  包含各账号的本地收藏、攻略进度、笔记、方案、分工、审核记录与本地机制图。备份文件不含凭证与角色库存。文件含个人记录，请勿公开分享。
                </p>
                <div className="actions">
                  <button className="primary" disabled={!!busy} onClick={() => send('backup')}>
                    <DatabaseBackup size={16} />
                    立即备份
                  </button>
                  <button className="btn" onClick={() => send('folder')}>
                    <FolderOpen size={16} />
                    备份目录
                  </button>
                </div>
                <details className="svcMove">
                  <summary>换电脑时如何带走数据</summary>
                  <p>
                    在这台电脑点击「立即备份」，到备份目录中复制刚创建的
                    Orbit-*.db。新电脑运行同版或更新版，点击「备份目录」并将文件放入，再刷新选择该文件。请只恢复自己的备份，恢复前会保存一份当前数据。使用同一账号重新授权后查看个人内容，服务密钥和每周任务需在新电脑单独配置。
                  </p>
                </details>
                {s.backups.length > 0 && (
                  <div className="svc-row">
                    <select
                      aria-label="选择备份"
                      value={name || s.backups[0]}
                      onChange={(e) => pick(e.target.value)}
                    >
                      {s.backups.map((f) => (
                        <option key={f}>{f}</option>
                      ))}
                    </select>
                    <button
                      className="btn"
                      disabled={!!busy}
                      onClick={() => send('restore', { name: name || s.backups[0] })}
                    >
                      <RotateCcw size={15} />
                      恢复所选备份
                    </button>
                  </div>
                )}
                <div className="svc-row">
                  <div>
                    <b>攻略搜索缓存 · {(s.cache / 1048576).toFixed(2)} MB</b>
                    <small>清理后相同的联网搜索可能再次计费。</small>
                  </div>
                  <button className="btn" disabled={!!busy || !s.cache} onClick={() => send('clear')}>
                    清理缓存
                  </button>
                </div>
              </>
            )}
            {tab === tabs[3] && (
              <>
                <h2>
                  <CheckCircle2 />
                  星轨 {s.version}
                </h2>
                <p>
                  {s.release.status || (s.prefs.updates ? '尚未完成版本检查' : '应用更新检查已关闭')}　
                  {when(s.checked)}
                </p>
                <div className="actions">
                  <button className="primary" disabled={!!busy || s.checking} onClick={() => send('check')}>
                    {busy === 'check' || s.checking ? '正在检查…' : '检查更新'}
                  </button>
                  {s.release.available && !s.staged && (
                    <button className="btn" disabled={!!busy} onClick={() => send('stage')}>
                      <Download size={16} />
                      {busy === 'stage' ? '下载及校验中…' : '下载并校验'}
                    </button>
                  )}
                  {s.staged && (
                    <button className="btn" disabled={!!busy} onClick={() => send('package')}>
                      切换到 {s.staged}
                    </button>
                  )}
                  {s.previous && (
                    <button className="btn" disabled={!!busy} onClick={() => send('previous')}>
                      回退到 {s.previous}
                    </button>
                  )}
                </div>
                <div className="svc-row">
                  <div>
                    <b>Bungie 图鉴、特性池与守护者数据</b>
                    <small>
                      {s.definitions.restartRequired
                        ? '待启用版'
                        : s.definitions.active
                          ? '本地更新版'
                          : '内置版'}{' '}
                      · {s.definitions.current}
                    </small>
                    <small>
                      {s.definitions.error || s.definitions.phase}
                      {s.definitions.checkedAt && ' · ' + when(s.definitions.checkedAt)}
                    </small>
                    {s.definitions.busy && (
                      <>
                        <progress value={s.definitions.progress} max={100} />
                        <small>
                          {s.definitions.files}/{s.definitions.total} 个组件 ·{' '}
                          {(s.definitions.bytes / 1048576).toFixed(1)} MB
                        </small>
                      </>
                    )}
                  </div>
                  {s.definitions.busy ? (
                    <button className="btn" disabled={!!busy} onClick={() => send('cancel-definitions')}>
                      取消
                    </button>
                  ) : s.definitions.restartRequired ? (
                    <span>请退出并重新启动</span>
                  ) : s.definitions.available ? (
                    <button className="btn" disabled={!!busy} onClick={() => send('definitions')}>
                      更新图鉴
                    </button>
                  ) : (
                    <span>
                      {s.definitions.error ? '检查未完成' : s.definitions.latest ? '已是最新' : '尚未比对'}
                    </span>
                  )}
                </div>
              </>
            )}
            {tab === tabs[5] && (
              <>
                <h2>DeepSeek · {s.meter.month}</h2>
                <p>
                  从 2.3
                  首次运行开始，统计此设备所有窗口和每周任务的官方调用。每次请求先占用一次额度，失败也占用。填
                  0 可禁用对应调用。
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    const f = new FormData(e.currentTarget)
                    void send('budget', {
                      caps: { search: Number(f.get('search')), model: Number(f.get('model')) },
                    })
                  }}
                >
                  {['search', 'model'].map((k) => {
                    const r = s.meter.rows[k]
                    return (
                      <div className="svc-row" key={k}>
                        <div>
                          <b>
                            {k === 'search' ? '网页搜索' : '模型复核与重排'} · {r?.attempts || 0} /{' '}
                            {s.meter.caps[k]}
                          </b>
                          <small>
                            成功 {r?.success || 0} 次{' '}
                            {k === 'model'
                              ? ' · 输入 ' + (r?.input || 0) + ' ／ 输出 ' + (r?.output || 0) + ' tokens'
                              : ''}
                          </small>
                        </div>
                        <label>
                          每月上限　
                          <input
                            type="number"
                            style={{ width: 92 }}
                            min="0"
                            max="9999"
                            required
                            name={k}
                            defaultValue={s.meter.caps[k]}
                          />
                        </label>
                      </div>
                    )
                  })}
                  <p>
                    按高峰费率估算约 ¥
                    {Object.values(s.meter.rows)
                      .reduce((a, r) => a + r.maxCost, 0)
                      .toFixed(4)}
                    。有 {Object.values(s.meter.rows).reduce((a, r) => a + r.missing, 0)}{' '}
                    次成功请求缺少用量或费率，未计入估算。实际费用以服务商账单为准。
                  </p>
                  <div className="actions">
                    <button className="primary" disabled={!!busy}>
                      保存上限
                    </button>
                    <LinkBtn url="https://api-docs.deepseek.com/zh-cn/quick_start/pricing">官方价格</LinkBtn>
                  </div>
                </form>
              </>
            )}
            {tab === tabs[4] && (
              <>
                <h2>
                  <Activity />
                  本机事件
                </h2>
                <p>保留最近 250 条服务事件，这里显示最新 35 条。不会记录身份凭证和游戏内对话。</p>
                {s.events.map(([t, k, v], i) => (
                  <div key={i} className="svc-event">
                    <time>{when(t)}</time>
                    <b>{k}</b>
                    <span>{v}</span>
                  </div>
                ))}
              </>
            )}
          </section>
        </>
      )}
    </div>
  )
}

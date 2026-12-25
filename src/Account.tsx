import { createContext, useContext, useState, useEffect, type FormEvent } from 'react'
import {
  ArrowRight,
  ShieldCheck,
  KeyRound,
  ExternalLink,
  RefreshCw,
  Check,
  LogOut,
  LoaderCircle,
  Copy,
  Radio,
  ChevronRight,
  Route,
  PackageOpen,
  MonitorPlay,
} from 'lucide-react'
import type { Profile, HistoryEntry, Activity } from './guardianTypes'
import { useApp, Cover, LinkBtn } from './ui'
import { Guardian } from './Guardian'
import { currentPath } from './routeIndex'
import { currentActivity, activityLocation } from './semantic'
import { findGuide } from './core'
import './account.css'

export type Session = {
  cached?: boolean
  owner?: string
  confidential?: boolean
  renewable?: boolean
  renewError?: string
  readWarning?: string
  slots?: { id: string; name: string; valid: boolean }[]
  configured: boolean
  signed: boolean
  busy: boolean
  waiting: boolean
  waitingUntil?: number
  expires?: number
  error?: string
  shopError?: string
  historyError?: string
  activityError?: string
  updated?: string
  activityUpdated?: string
  follow: boolean
  activity?: Activity
  profile?: Profile
  accounts?: { id: string; type: number; name: string; platform: string; primary: boolean }[]
  selected?: string
  history?: HistoryEntry[]
  redirect: string
}
export const initial: Session = {
  configured: false,
  signed: false,
  busy: false,
  waiting: false,
  follow: true,
  redirect: 'orbitguide-d2://oauth/callback',
}
export const Connection = createContext<{
  state: Session
  run: (action: string, value?: unknown) => Promise<boolean>
}>({ state: initial, run: async () => false })
const portal = 'https://www.bungie.net/en/Application'
const fmt = (s: string) => new Date(s).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
const browserLogin = 'https://github.com/Bungie-net/api/wiki/OAuth-Documentation'
function Setup({ close }: { close?: () => void }) {
  const { state: s, run } = useContext(Connection)
  const { toast } = useApp()
  const [privateApp, usePrivateApp] = useState(false)
  const [saving, wait] = useState(false)
  const [copied, copy] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!window.pywebview) return toast('请在 Windows 桌面程序中配置应用。')
    const form = e.currentTarget
    const f = new FormData(form)
    wait(true)
    try {
      if (
        s.configured &&
        !window.confirm('更换应用会清除所有已保存账号的会话和离线库存。个人笔记和配装会保留。确定继续？')
      )
        return
      const ok = await run('configure', {
        client: f.get('client'),
        key: f.get('key'),
        secret: privateApp ? f.get('secret') : '',
      })
      if (!ok) return
      form.reset()
      close?.()
      await run('login')
    } finally {
      wait(false)
    }
  }
  return (
    <div className="connect-grid">
      <section className="panel setup">
        <h2>
          <Route />
          首次连接
        </h2>
        <p>首次需要注册自己的 Bungie 应用。以后只需在浏览器里登录并授权。</p>
        <ol>
          <li>
            <LinkBtn url={portal}>打开 Bungie 开发者门户</LinkBtn>
            <p>新建应用，选择与本地设置一致的 OAuth 类型。Public 需要定期授权，Confidential 支持刷新令牌。</p>
          </li>
          <li>
            填写回调地址（Redirect URL）
            <div className="callback">
              <code>{s.redirect}</code>
              <button
                className="icon"
                type="button"
                title="复制回调地址"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(s.redirect)
                    copy(true)
                    setTimeout(() => copy(false), 2500)
                  } catch {
                    toast('请选中地址手动复制')
                  }
                }}
              >
                {copied ? <Check size={16} /> : <Copy size={16} />}
              </button>
            </div>
          </li>
          <li>
            勾选以下两项读取权限
            <code>ReadBasicUserProfile</code>
            <code>ReadDestinyInventoryAndVault</code>
            <p>
              需要在游戏中切换配装、存取或锁定装备时，额外勾选 <b>MoveEquipDestinyItems</b>
              。每次操作均需在本机确认。
            </p>
            <p>保存后填写同一应用的凭证。</p>
          </li>
        </ol>
      </section>
      <form className="panel setup" onSubmit={submit} autoComplete="off">
        <h2>
          <KeyRound />
          应用配置
        </h2>
        <p>仅在自己的电脑上配置。凭证使用 Windows 当前用户加密保存。请勿填写游戏密码或访问令牌。</p>
        <label>
          授权类型
          <select
            aria-label="授权类型"
            value={privateApp ? 'private' : 'public'}
            onChange={(e) => usePrivateApp(e.target.value === 'private')}
          >
            <option value="public">Public · 浏览器重新授权</option>
            <option value="private">Confidential · 个人应用自动续期</option>
          </select>
        </label>
        {privateApp && (
          <>
            <label>
              Client Secret
              <input type="password" name="secret" maxLength={256} autoComplete="new-password" required />
            </label>
            <p>
              仅适用于你自己控制的 Confidential 应用。不要打包或分享本机密钥。刷新令牌失效时仍需重新授权。
            </p>
          </>
        )}
        <label>
          Client ID
          <input
            required
            type="text"
            maxLength={16}
            pattern="[0-9]+"
            inputMode="numeric"
            autoComplete="off"
            name="client"
            placeholder="应用的数字编号"
          />
        </label>
        <label>
          API Key
          <input
            required
            type="password"
            autoComplete="new-password"
            maxLength={180}
            name="key"
            placeholder="Bungie 应用密钥"
          />
        </label>
        <button className="primary" disabled={saving}>
          {saving ? '正在打开授权页…' : '保存并前往 Bungie 授权'}
          <ExternalLink size={15} />
        </button>
        {close && (
          <button type="button" className="btn" onClick={close}>
            取消
          </button>
        )}
        <small>
          授权期间，星轨会临时注册本机回调协议。浏览器询问时选择打开星轨。授权完成或超时后自动清理。
        </small>
      </form>
    </div>
  )
}
export function matched(s: Session) {
  return currentActivity(s)?.guideId
}
export function currentGuide(s: Session) {
  const activity = currentActivity(s)
  return activityLocation(s)?.item || (activity && currentPath(activity.hash, activity.guideId))
}
export function LiveGuide({ compact = false }: { compact?: boolean }) {
  const { state: s } = useContext(Connection)
  const { guides, open, overlay, mini, data } = useApp()
  const g = currentGuide(s) || findGuide(guides, matched(s), data.tiers)
  if (!currentActivity(s) || !s.activity || (!g && (compact || mini))) return null
  if (!g) return <p className="session-note">当前活动 · {s.activity.name}　暂时没有匹配的原作。</p>
  return (
    <div className={'live-guide ' + (compact ? 'slim' : '')}>
      <button onClick={() => open(g)}>
        <Radio size={17} />
        <span>
          当前活动 · {s.activity.role ? s.activity.role + ' · ' : ''}
          {s.activity.name}
          <strong>{g.title}</strong>
        </span>
        <ChevronRight size={16} />
      </button>
      {!compact && !mini && (
        <button className="btn" onClick={() => overlay(g.jump != null ? g.id + '#jump-' + g.jump : g.id)}>
          <MonitorPlay size={15} />
          小窗阅读
        </button>
      )}
    </div>
  )
}
export function AccountPage() {
  const { state: s, run } = useContext(Connection)
  const { nav, data } = useApp()
  const [edit, configure] = useState(false)
  const [forget, confirm] = useState(false)
  const [now, clock] = useState(Date.now())
  useEffect(() => {
    if (!s.waiting) return
    const timer = setInterval(() => clock(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [s.waiting])
  const chosen = s.accounts?.find((a) => a.id === s.selected)
  const connected = s.signed
  const left = Math.max(0, Math.ceil((s.waitingUntil || 0) - now / 1000))
  return (
    <div className="accountPage">
      <section className={'profile-banner ' + (connected ? 'connected' : '')}>
        <Cover n="story" />
        <div>
          <div className="eyebrow">
            <ShieldCheck size={16} />
            BUNGIE.NET　·　个人账号
          </div>
          <h1>{connected ? chosen?.name || '我的守护者' : '连接你的守护者'}</h1>
          {connected ? (
            <p>
              {chosen?.platform}
              {chosen?.primary ? ' · 跨平台存档主账号' : ''}
              {s.updated ? '　上次同步 ' + fmt(s.updated) : '　读取人物信息中'}
              {s.expires ? '　授权至 ' + fmt(new Date(s.expires * 1000).toISOString()) : ''}
            </p>
          ) : (
            <p>查看自己的装备与库存，根据正在挑战的副本找到攻略。</p>
          )}
        </div>
        <div className="account-tools">
          {connected ? (
            <>
              <button className="primary" disabled={s.busy} onClick={() => run('refresh')}>
                <RefreshCw className={s.busy ? 'spin' : ''} size={16} />
                {s.busy ? '同步中' : '同步资料'}
              </button>
              <button className="btn" onClick={() => run('logout')}>
                <LogOut size={15} />
                退出登录
              </button>
            </>
          ) : s.configured && !edit && !s.waiting && !s.busy ? (
            <button className="primary" onClick={() => run('login')}>
              Bungie 登录
              <ArrowRight size={17} />
            </button>
          ) : null}
        </div>
      </section>
      {s.slots?.length && !s.waiting && !edit ? (
        <details className="orbit-identities panel">
          <summary>本机账号 · {s.slots.length}　管理与切换</summary>
          <div className="split">
            <span />
            <button className="btn" onClick={() => run('login')}>
              添加账号
            </button>
          </div>
          {s.slots.map((slot) => (
            <div className="option" key={slot.id}>
              <strong>{slot.name}</strong>
              <small>{slot.valid ? '授权可用' : '需重新授权'}</small>
              <div className="grow" />
              {slot.id === s.owner ? (
                <span className="peridot">使用中</span>
              ) : (
                <button className="btn" onClick={() => run('switch', slot.id)}>
                  切换
                </button>
              )}
              <button
                className="btn"
                onClick={() => {
                  if (window.confirm('移除此账号的本机会话和离线库存？个性化设置会保留。'))
                    void run('remove', slot.id)
                }}
              >
                移除
              </button>
            </div>
          ))}
        </details>
      ) : null}
      {s.cached && (
        <section className="panel">
          <h2>离线快照 · 只读</h2>
          <p>
            {s.updated && new Date(s.updated).toLocaleString('zh-CN')}{' '}
            保存的库存与装备。同步完成前已停用游戏写入。
          </p>
          <button className="btn" onClick={() => nav('vault')}>
            查看保险库
          </button>
        </section>
      )}
      {s.renewError && <p className="warn">{s.renewError}</p>}
      {s.readWarning && <p className="warn">{s.readWarning}</p>}
      {connected && (
        <p className="auth-state" hidden={!!s.slots?.length && s.renewable}>
          {s.renewable
            ? '已启用自动续期'
            : s.confidential
              ? '本次授权未返回可用的刷新令牌'
              : 'Public 授权 · 到期后需重新登录'}
        </p>
      )}
      {s.error && (
        <p className="warn" role="alert">
          {s.error}
        </p>
      )}
      {!connected && (s.waiting || s.busy) ? (
        <section className="panel auth-wait">
          <LoaderCircle size={27} className="spin" />
          <h2>{s.waiting ? '在系统浏览器中完成授权' : '正在确认授权'}</h2>
          {s.waiting && (
            <p>
              确认后允许浏览器打开星轨，剩余 {Math.floor(left / 60)} 分 {String(left % 60).padStart(2, '0')}{' '}
              秒。
            </p>
          )}
          <button className="btn" onClick={() => run('cancel')}>
            取消登录
          </button>
        </section>
      ) : !connected && (!s.configured || edit) ? (
        <Setup close={s.configured ? () => configure(false) : undefined} />
      ) : !connected ? (
        <section className="panel reauth">
          <h2>
            <Check />
            应用已配置
          </h2>
          <p>
            通过 Bungie 授权后，星轨将同步角色、库存、商店和活动。
            {s.confidential
              ? 'Confidential 应用将在获取刷新令牌后启用自动续期。'
              : 'Public 应用到期后需要重新登录。'}
          </p>
          <div className="actions">
            <button className="btn" onClick={() => configure(true)}>
              更换应用
            </button>
            <button
              className="btn"
              onClick={() => {
                if (forget) {
                  void run('forget')
                  confirm(false)
                } else confirm(true)
              }}
            >
              {forget ? '确认清除配置' : '清除本机配置'}
            </button>
          </div>
        </section>
      ) : (
        <>
          <div className="account-bar">
            {s.accounts?.length ? (
              <select
                aria-label="游戏平台"
                value={s.selected}
                onChange={(e) => run('membership', e.target.value)}
              >
                {s.accounts.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.platform} · {m.name}
                    {m.primary ? '（主账号）' : ''}
                  </option>
                ))}
              </select>
            ) : (
              <span />
            )}
            <label>
              <span
                title={
                  'Bungie 约每 40 秒同步 · ' + data.keys.widgets + ' 战斗浮窗 · ' + data.keys.search + ' 搜索'
                }
              >
                自动匹配副本攻略
              </span>
              <button
                role="switch"
                aria-checked={s.follow}
                className={'toggle ' + (s.follow ? 'on' : '')}
                onClick={() => run('follow', !s.follow)}
              >
                <i />
              </button>
            </label>
          </div>

          {s.follow && s.activityError && <p className="warn">当前活动同步失败。{s.activityError}</p>}
          <LiveGuide />
          {s.profile && !s.cached ? (
            <Guardian
              profile={s.profile}
              history={s.history || []}
              historyError={s.historyError || ''}
              onCharacter={(id) => void run('character', id)}
            />
          ) : (
            !s.error &&
            !s.cached && (
              <div className="empty">
                <LoaderCircle className="spin" />
                正在读取账号数据…
              </div>
            )
          )}
        </>
      )}
      {!connected && (
        <div className="account-offline">
          <button onClick={() => nav('guide')}>
            <Route size={17} />
            浏览攻略索引
          </button>
          <button onClick={() => nav('world')}>
            <PackageOpen size={17} />
            世界动态
          </button>
          <LinkBtn url={browserLogin}>OAuth 文档</LinkBtn>
        </div>
      )}
    </div>
  )
}

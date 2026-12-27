import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  GripHorizontal,
  BookOpen,
  LayoutPanelTop,
  ExternalLink,
  BadgeCheck,
  Crosshair,
  MapPinned,
  LocateFixed,
  Orbit,
  Pin,
  Radio,
  Undo2,
  X,
} from 'lucide-react'
import type { HudLink } from './HudSources'
import type { Feed } from './HudFeed'
import './widgets.css'

type Display = {
  editing: boolean
  kind: 'step' | 'route' | 'diagram' | 'tactic'
  duty?: string
  picture?: boolean
  diagramVersion?: number
  preset?: string
  keys: Record<string, string>
  box: { enabled: boolean; alpha: number; scale: number }
  content: Partial<Feed>
}
const root = createRoot(document.getElementById('widgets')!)
const post = (act: string, val?: unknown) => window.pywebview?.api.rpc(act, val)
function Source({ c, link, short = false }: { c: Partial<Feed>; link: HudLink; short?: boolean }) {
  const [failed, fail] = useState(false)
  return (
    <button
      className={'quickLink ' + link.kind}
      title={link.title + ' · 系统浏览器打开'}
      onClick={async () => {
        try {
          fail(!(await post('source', { point: c.point || c.key, url: link.url })))
        } catch {
          fail(true)
        }
      }}
    >
      {link.kind === 'guide' ? (
        <BookOpen size={12} />
      ) : link.kind === 'map' ? (
        <MapPinned size={12} />
      ) : (
        <ExternalLink size={12} />
      )}
      <span>{failed ? '重试' : short ? '原作' : link.caption}</span>
    </button>
  )
}
function Brief({ content: c, duty, editing, keys }: Pick<Display, 'content' | 'duty' | 'editing' | 'keys'>) {
  const links = c.links || []
  const [offset, set] = useState(0)
  const start = offset < links.length ? offset : 0
  const primary = links[0]
  return (
    <>
      <header>
        <Crosshair size={16} />
        <span>{duty ? '我的分工' : primary ? '本步资料' : '分工与原作'}</span>
        <small>
          {c.index != null && c.index >= 0 ? '第 ' + (c.index + 1) + ' 步' : c.route || '战斗浮窗'}
        </small>
      </header>
      <p className={duty ? 'roleText' : ''}>
        {duty || primary?.title || '在偏好设置中填写本关分工，或固定带有原作的攻略。'}
      </p>
      <footer>
        {editing ? (
          <>
            {links.slice(start, start + 3).map((link) => (
              <Source key={link.url} c={c} link={link} />
            ))}
            {links.length > 3 && (
              <button title="切换资料" onClick={() => set(start + 3 >= links.length ? 0 : start + 3)}>
                <ChevronRight size={14} />
              </button>
            )}
            {!links.length && <span>没有分工或资料时自动隐藏</span>}
          </>
        ) : (
          <>
            <span>
              {links
                .map((l) => l.caption)
                .slice(0, 3)
                .join(' · ') || c.route}
            </span>
            <span>{keys.hudEdit} 编辑</span>
          </>
        )}
      </footer>
    </>
  )
}

function Diagram({
  content: c,
  picture,
  version,
  editing,
}: {
  content: Partial<Feed>
  picture?: boolean
  version?: number
  editing: boolean
}) {
  const [img, set] = useState('')
  const map = c.links?.find((l) => l.kind === 'map' || l.kind === 'reference')
  useEffect(() => {
    let current = true
    set('')
    if (picture)
      void post('image')?.then((src: string) => {
        if (current) set(src)
      })
    return () => {
      current = false
    }
  }, [picture, version])
  return (
    <>
      <header>
        <span>{c.route || '机制图'}</span>
        {editing && map && <Source c={c} link={map} />}
        <small>{c.index != null && c.index >= 0 ? '第 ' + (c.index + 1) + ' 步' : ''}</small>
      </header>
      {img ? (
        <img className="mechanicsMap" src={img} alt="本地机制图" />
      ) : (
        <p>
          {picture
            ? '正在读取本地图解'
            : '在「偏好设置 → 战斗浮窗」给副本或步骤添加机制图。没有图片时将自动隐藏。'}
        </p>
      )}
    </>
  )
}
function Hud({ editing, kind, keys, box, content: c, picture, diagramVersion, preset, duty }: Display) {
  const step = kind === 'step'
  const index = c.index ?? -1
  const count = c.steps?.length || 0
  const pages = editing && count > 9
  const [offset, page] = useState<number>()
  const lo = (pages ? offset : undefined) ?? Math.max(0, Math.min(index - 4, count - 9))
  const pinned = c.source === '手动固定'
  const undo = editing && c.canUndo && (
    <button title="撤销上次定位" onClick={() => post('undo')}>
      <Undo2 size={13} />
      撤销
    </button>
  )
  function turnPage(to: number) {
    if (!pinned) void post('hold')
    page(to)
  }
  return (
    <div
      className={
        'hudFrame ' +
        kind +
        (editing ? ' editing' : '') +
        (c.reduce ? ' reduce' : '') +
        (!box.enabled ? ' disabled' : '')
      }
      onWheel={(e) => {
        if (editing) void post(e.shiftKey ? 'alpha' : 'scale', -(e.deltaY || e.deltaX))
      }}
    >
      {editing && (
        <div className="design">
          <span className="pywebview-drag-region" title="拖动位置 · 滚轮缩放 · Shift + 滚轮调透明度">
            <GripHorizontal size={16} />
            {preset === 'raid' ? '开荒' : preset === 'compact' ? '精简' : '移动'}
          </span>
          <button onClick={() => post('scale', box.scale >= 145 ? -1 : 1)} title="滚轮缩放">
            {box.scale}%
          </button>
          <button onClick={() => post('alpha', box.alpha >= 100 ? -1 : 1)} title="Shift + 滚轮调透明度">
            不透明 {box.alpha}%
          </button>
          <button title="此组件恢复自动排列" onClick={() => post('align')}>
            <LayoutPanelTop size={13} />
          </button>
          <button onClick={() => post('toggle')} title="显示或隐藏此组件">
            {box.enabled ? <Eye size={15} /> : <EyeOff size={15} />}
          </button>
          <button className="finish" onClick={() => post('finish')} title="保存布局并穿透鼠标">
            <Check size={16} />
          </button>
          <button title="关闭浮窗" onClick={() => post('hide')}>
            <X size={14} />
          </button>
        </div>
      )}
      <article style={{ zoom: box.scale / 100 }}>
        {kind === 'tactic' ? (
          <Brief content={c} duty={duty} editing={editing} keys={keys} />
        ) : kind === 'diagram' ? (
          <Diagram content={c} picture={picture} version={diagramVersion} editing={editing} />
        ) : step ? (
          <>
            <header>
              <span>{c.title || '步骤提示'}</span>
              <small className="origin">{c.source}</small>
              {count > 0 && (
                <small>
                  {index >= 0 ? index + 1 : '–'} / {count}
                </small>
              )}
            </header>
            {count > 0 && index >= 0 && (
              <div className="stepProgress">
                <i style={{ width: ((index + 1) / count) * 100 + '%' }} />
              </div>
            )}
            {c.candidates?.length ? (
              <div className="candidates">
                {c.candidates.map((i) => (
                  <button key={i} title={c.steps?.[i]} disabled={!editing} onClick={() => post('step', i)}>
                    <span>
                      第 {i + 1} 步 · {c.steps?.[i]}
                    </span>
                  </button>
                ))}
                {editing && <button onClick={() => post('hold')}>都不对</button>}
              </div>
            ) : (
              <p className={c.cue ? 'cue' : ''}>{c.cue || c.body || '等待本机活动信息'}</p>
            )}
            <footer>
              {editing ? (
                <>
                  <button title="上一步" disabled={index <= 0} onClick={() => post('prev')}>
                    <ChevronLeft size={16} />
                  </button>
                  <button title="下一步" disabled={!count || index >= count - 1} onClick={() => post('next')}>
                    <ChevronRight size={16} />
                  </button>
                  {c.key && (
                    <button title="打开当前攻略" onClick={() => post('read')}>
                      查看攻略
                    </button>
                  )}
                  {c.links?.[0] && <Source c={c} link={c.links[0]} short />}
                  {undo}
                  <button title="取消手动固定，恢复活动跟随" onClick={() => post('follow')}>
                    <LocateFixed size={13} />
                    跟随
                  </button>
                </>
              ) : (
                <span>
                  {c.candidates?.length
                    ? keys.hudEdit + ' 确认候选'
                    : c.cue
                      ? '我的提示'
                      : c.objective || (c.next ? '下一步 · ' + c.next : keys.hudEdit + ' 编辑布局')}
                </span>
              )}
            </footer>
          </>
        ) : (
          <>
            <header>
              <Orbit size={18} />
              <span>{c.route || '星轨'}</span>
              <small>
                {pinned ? <Pin size={12} /> : <Radio size={12} />}
                {c.source || '等待活动'}
              </small>
            </header>
            {count > 0 ? (
              <div className="segments">
                {pages && (
                  <button
                    className="page"
                    title="前九步"
                    disabled={!lo}
                    onClick={() => turnPage(Math.max(0, lo - 9))}
                  >
                    <ChevronLeft size={13} />
                  </button>
                )}
                {c.steps?.slice(lo, lo + 9).map((s, j) => {
                  const i = j + lo
                  return (
                    <button
                      key={i}
                      title={s}
                      aria-current={i === index ? 'step' : undefined}
                      disabled={!editing}
                      onClick={() => post('step', i)}
                    >
                      {c.checks?.[i] ? <Check size={12} /> : i + 1}
                    </button>
                  )
                })}
                {pages && (
                  <button
                    className="page"
                    title="后九步"
                    disabled={lo + 9 >= count}
                    onClick={() => turnPage(Math.min(count - 9, lo + 9))}
                  >
                    <ChevronRight size={13} />
                  </button>
                )}
              </div>
            ) : (
              <p>从副本导航固定，或登录后跟随活动</p>
            )}
            <footer>
              <span>
                {c.category || '星轨'}　
                {count ? c.checks?.filter(Boolean).length + ' / ' + count + ' 已勾选' : ''}
              </span>
              {undo}
              {editing && (pinned || c.source === '暂停跟随') && (
                <button title="恢复活动跟随" onClick={() => post('follow')}>
                  跟随
                </button>
              )}
              {editing && c.canMark && index >= 0 ? (
                <button
                  className="markStep"
                  aria-pressed={!!c.checks?.[index]}
                  title="切换当前步骤的完成状态"
                  onClick={() => post('mark', { point: c.point })}
                >
                  <BadgeCheck size={13} />
                  {c.checks?.[index] ? '撤销完成' : '标为完成'}
                </button>
              ) : (
                <span>{keys.hudEdit} 编辑</span>
              )}
            </footer>
          </>
        )}
      </article>
    </div>
  )
}
function update(data: Display) {
  if (data?.box)
    root.render(<Hud key={[data.editing, data.content?.key, data.content?.index].join('/')} {...data} />)
}
let pushed = false
window.orbitEvent = (a, s) => {
  if (a === 'widgets') {
    pushed = true
    update(s)
  }
}
async function start() {
  const s = await post('state')
  if (!pushed) update(s)
}
if (window.pywebview?.api) void start()
else window.addEventListener('pywebviewready', start, { once: true })

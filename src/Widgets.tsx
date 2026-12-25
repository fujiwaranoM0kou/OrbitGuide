import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  GripHorizontal,
  LocateFixed,
  Orbit,
  Pin,
  Radio,
  X,
} from 'lucide-react'
import type { Feed } from './HudFeed'
import './widgets.css'

type Display = {
  editing: boolean
  kind: 'step' | 'route' | 'diagram'
  picture?: boolean
  diagramVersion?: number
  preset?: string
  keys: Record<string, string>
  box: { enabled: boolean; alpha: number; scale: number }
  content: Partial<Feed>
}
const root = createRoot(document.getElementById('widgets')!)
const post = (act: string, val?: number) => window.pywebview?.api.rpc(act, val)
function Diagram({
  content: c,
  picture,
  version,
}: {
  content: Partial<Feed>
  picture?: boolean
  version?: number
}) {
  const [img, set] = useState('')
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
function Hud({ editing, kind, keys, box, content: c, picture, diagramVersion, preset }: Display) {
  const step = kind === 'step'
  const index = c.index ?? -1
  const count = c.steps?.length || 0
  const pages = editing && count > 9
  const [offset, page] = useState<number>()
  const lo = (pages ? offset : undefined) ?? Math.max(0, Math.min(index - 4, count - 9))
  const pinned = c.source === '手动固定'
  return (
    <div
      className={'hudFrame ' + kind + (editing ? ' editing' : '') + (!box.enabled ? ' disabled' : '')}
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
        {kind === 'diagram' ? (
          <Diagram content={c} picture={picture} version={diagramVersion} />
        ) : step ? (
          <>
            <header>
              <span>{c.title || '步骤提示'}</span>
              {count > 0 && (
                <small>
                  {index >= 0 ? index + 1 : '–'} / {count}
                </small>
              )}
            </header>
            <p className={c.cue ? 'cue' : ''}>{c.cue || c.body || '等待本机活动信息'}</p>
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
                  <button title="取消手动固定，恢复活动跟随" onClick={() => post('follow')}>
                    <LocateFixed size={13} />
                    跟随活动
                  </button>
                </>
              ) : (
                <span>
                  {c.cue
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
                    onClick={() => page(Math.max(0, lo - 9))}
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
                    onClick={() => page(Math.min(count - 9, lo + 9))}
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
              <span>{keys.hudEdit} 编辑</span>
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

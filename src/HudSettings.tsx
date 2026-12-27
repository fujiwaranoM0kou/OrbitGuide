import { useState, useEffect, useRef } from 'react'
import {
  ImagePlus,
  MapPinned,
  Trash2,
  Crosshair,
  LayoutPanelTop,
  Pin,
  PanelsTopLeft,
  ListChecks,
  MessageSquareText,
  Image,
  ArrowDownRight,
  ArrowDownLeft,
  Columns2,
} from 'lucide-react'
import { useApp, LinkBtn } from './ui'
import { rpc } from './core'
import { paths, book, stepId, label } from './routeIndex'
import { chartLinks } from './HudSources'
import './HudSettings.css'

type Profiles = {
  main: string
  current: string
  bindings: Record<string, string>
  duties: Record<string, string>
  docks: Record<string, string>
  custom: Record<string, boolean>
  components: Record<string, Record<string, boolean>>
}
const components = [
  ['step', '步骤提示', MessageSquareText],
  ['route', '关卡进度', ListChecks],
  ['tactic', '分工与原作', Crosshair],
  ['diagram', '本地机制图', Image],
] as const
const docks = [
  ['right', '右侧', ArrowDownRight],
  ['left', '左侧', ArrowDownLeft],
  ['split', '双栏', Columns2],
] as const

const modes = [
  ['default', '标准'],
  ['compact', '精简'],
  ['raid', '开荒'],
]
const choices = paths.filter((p) => !p.old).concat(paths.filter((p) => p.old))
export function HudSettings({ owner }: { owner: string }) {
  return <Settings key={owner} owner={owner} />
}
function Settings({ owner }: { owner: string }) {
  const { toast, data } = useApp()
  const [profiles, set] = useState<Profiles>()
  const [route, choose] = useState(
    () => data.recent.find((id) => id.startsWith('path-') && book[id.slice(5)])?.slice(5) ?? choices[0].key,
  )
  const [step, select] = useState('')
  const [attached, mark] = useState(false)
  const [busy, wait] = useState(false)
  const target = step || route
  const path = book[route]
  const file = useRef<HTMLInputElement>(null)
  const [draft, write] = useState('')
  const index = path.steps.findIndex((s) => stepId(path, s) === step)
  const materials = chartLinks(path, path.steps[index])
  const stored = profiles?.duties?.[target] || ''
  useEffect(() => {
    write(stored)
  }, [target, stored])
  useEffect(() => {
    let current = true
    let rev = 0
    function refresh() {
      const n = ++rev
      void rpc('panels', { op: 'profiles', owner })
        .then((v) => {
          if (current && n === rev && v?.bindings) set(v)
        })
        .catch(() => {})
    }
    refresh()
    window.addEventListener('orbitHudLayout', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      current = false
      window.removeEventListener('orbitHudLayout', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [owner])
  useEffect(() => {
    let active = true
    mark(false)
    void rpc('panels', { op: 'checkDiagram', route: target, owner }).then((v) => {
      if (active) mark(!!v?.attached)
    })
    return () => {
      active = false
    }
  }, [target, owner])
  async function change(op: string, config: object) {
    wait(true)
    try {
      const result = await rpc('panels', { op, owner, ...config })
      if (!result?.bindings) return toast(result?.error || '请在 Windows 版更新设置')
      set(result)
      if (op === 'diagram' || op === 'removeDiagram') mark(op === 'diagram')
      toast(op === 'diagram' ? '机制图已保存，选中该关时显示' : '已保存')
    } catch {
      toast('保存失败，请重试')
    } finally {
      wait(false)
    }
  }
  async function upload(f: File) {
    if (!['image/png', 'image/webp', 'image/jpeg'].includes(f.type) || f.size > 5242880)
      return toast('请选择 5 MB 内的 PNG、JPEG 或 WebP')
    wait(true)
    try {
      const bitmap = await createImageBitmap(f)
      const size = bitmap.width * bitmap.height
      bitmap.close()
      if (size > 25000000) throw Error()
      const image = await new Promise<string>((ok, no) => {
        const reader = new FileReader()
        reader.onload = () => ok(String(reader.result))
        reader.onerror = no
        reader.readAsDataURL(f)
      })
      await change('diagram', { route: target, image })
    } catch {
      toast('图片无法打开或超过 2500 万像素')
    } finally {
      wait(false)
    }
  }
  if (!profiles) return null
  const preset = profiles.main
  const specific = profiles.bindings[route] || preset
  const list = profiles.components?.[preset]
  const dock = profiles.docks?.[preset]
  const assigned = profiles.duties?.[route]
  const run = async () => {
    if (index < 0) return
    const msg = await rpc('panels', { op: 'pin', pin: { key: route, step: index } })
    toast(msg || '已固定本步 · ' + data.keys.hudEdit + ' 编辑')
  }
  return (
    <fieldset className="hudConfig" disabled={busy}>
      <div className="hudModes">
        <span>常用布局</span>
        {modes.map(([key, name]) => (
          <button
            key={key}
            aria-pressed={profiles.main === key}
            onClick={() => change('preset', { preset: key })}
          >
            {name}
          </button>
        ))}
        <small>每套布局分别记住组件位置、缩放和透明度</small>
      </div>
      {list && (
        <details>
          <summary>
            <LayoutPanelTop size={16} /> 组件与位置{' '}
            <small>
              {components.filter(([id]) => list[id]).length} 个已启用 ·{' '}
              {profiles.custom?.[preset] ? '手动调整' : docks.find(([id]) => id === dock)?.[1]}
            </small>
          </summary>
          <div className="hudSetup">
            <div className="hudChoices">
              {components.map(([id, caption, Icon]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={list[id]}
                  onClick={() => change('component', { preset, kind: id, enabled: !list[id] })}
                >
                  <Icon size={15} />
                  <span>{caption}</span>
                  <i />
                </button>
              ))}
            </div>
            <div className="hudModes">
              <span>自动排列</span>
              {docks.map(([id, name, Icon]) => (
                <button
                  title={'将本套布局的所有组件重新靠边排列'}
                  key={id}
                  aria-pressed={dock === id && !profiles.custom?.[preset]}
                  onClick={() => change('arrange', { preset, dock: id })}
                >
                  <Icon size={14} />
                  {name}
                </button>
              ))}
            </div>
            <p>
              选择排列方式会重置本套组件位置，保留大小和透明度。按 {data.keys.hudEdit}{' '}
              可拖动各组件，也能单独恢复靠边。
            </p>
          </div>
        </details>
      )}
      <details>
        <summary>
          <MapPinned size={16} /> 副本布局、分工与机制图{' '}
          <small>{Object.keys(profiles.bindings).length} 个专属布局</small>
        </summary>
        <div className="hudTarget">
          <select
            aria-label="选择副本"
            value={route}
            onChange={(e) => {
              choose(e.target.value)
              select('')
            }}
          >
            {choices.map((p) => (
              <option key={p.key} value={p.key}>
                {p.category} · {p.name} {profiles.duties?.[p.key] ? ' ◆' : ''}
                {p.old ? '（历史）' : ''}
              </option>
            ))}
          </select>
          <select
            aria-label="副本布局"
            value={profiles.bindings[route] || ''}
            onChange={(e) => change('binding', { route, preset: e.target.value })}
          >
            <option value="">跟随常用布局</option>
            {modes.map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
          <select aria-label="机制图对应阶段" value={step} onChange={(e) => select(e.target.value)}>
            <option value="">整个副本</option>
            {path.steps.map((s) => (
              <option value={stepId(path, s)} key={s.id}>
                {label(s)} · {s.mission || s.text.slice(0, 20)}
                {profiles.duties?.[stepId(path, s)] ? ' ◆' : ''}
              </option>
            ))}
          </select>
          <div className="actions">
            <input
              type="file"
              ref={file}
              hidden
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void upload(f)
              }}
            />
            <button className="btn" onClick={() => file.current?.click()}>
              <ImagePlus size={15} />
              {attached ? '替换' : '添加'}机制图
            </button>
            {attached && (
              <button
                className="icon"
                title="移除关联的本地副本"
                onClick={() => change('removeDiagram', { route: target })}
              >
                <Trash2 size={15} />
              </button>
            )}
          </div>
        </div>
        <div className="hudBrief">
          <div className="hudBriefTop">
            <label htmlFor="hudDuty">
              <Crosshair size={15} />
              我的分工
            </label>
            <small>
              {step ? '本步骤' : '整个副本'} · {modes.find(([v]) => v === specific)?.[1]}布局
            </small>
            {index >= 0 && (
              <button type="button" className="btn" onClick={run}>
                <Pin size={13} />
                固定本步
              </button>
            )}
          </div>
          <div className="hudBriefForm">
            <input
              id="hudDuty"
              type="text"
              value={draft}
              maxLength={60}
              placeholder={
                step && assigned ? '继承副本分工 · ' + assigned : '写下自己的位置、分工或报点，最多 60 字'
              }
              onChange={(e) => write(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && draft.trim() !== stored)
                  void change('duty', { route: target, value: draft })
              }}
            />
            <button
              type="button"
              className="btn"
              disabled={draft.trim() === stored}
              onClick={() => change('duty', { route: target, value: draft })}
            >
              {!draft.trim() && stored ? '移除分工' : '保存分工'}
            </button>
          </div>
          <p>步骤分工和图片优先，移除后沿用副本设置。◆ 标记已有分工。图片仅存本机，单张上限 5 MB。</p>
        </div>
        <div className="hudLinks">
          <span>
            <PanelsTopLeft size={15} />
            原站资料
          </span>
          {materials.map((link) => (
            <span key={link.url} title={link.title}>
              <LinkBtn url={link.url}>{link.caption}</LinkBtn>
            </span>
          ))}
          <LinkBtn url="https://kwtd.gg/atlas">Raid Atlas</LinkBtn>
        </div>
        <p>
          选择地牢或突袭的具体阶段查看对应的 Endgame Atlas 章节。点击资料会打开系统浏览器，星轨不会下载原图。
        </p>
      </details>
    </fieldset>
  )
}

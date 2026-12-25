import { useState, useEffect, useRef } from 'react'
import { ImagePlus, MapPinned, Trash2 } from 'lucide-react'
import { useApp, LinkBtn } from './ui'
import { rpc } from './core'
import { paths, book, stepId, label } from './routeIndex'

type Profiles = { main: string; current: string; bindings: Record<string, string> }
const modes = [
  ['default', '标准'],
  ['compact', '精简'],
  ['raid', '开荒'],
]
const choices = paths.filter((p) => !p.old).concat(paths.filter((p) => p.old))
export function HudSettings({ owner }: { owner: string }) {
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
  useEffect(() => {
    let current = true
    void rpc('panels', { op: 'profiles' }).then((v) => {
      if (current && v?.bindings) set(v)
    })
    return () => {
      current = false
    }
  }, [])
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
      <details>
        <summary>
          <MapPinned size={16} /> 副本专属布局与机制图{' '}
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
                {p.category} · {p.name}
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
        <p>
          优先显示当前步骤的图片。仅保存在此电脑，单张上限 5 MB。可在{' '}
          <LinkBtn url="https://kwtd.gg/atlas">Raid Atlas</LinkBtn> 查阅社区地图。
        </p>
      </details>
    </fieldset>
  )
}

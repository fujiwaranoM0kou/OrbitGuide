import { safeImage } from './imageBounds'
import { useState, useEffect, useRef, type PointerEvent } from 'react'
import {
  ScanText,
  FolderOpen,
  Trash2,
  Focus,
  SquareDashedMousePointer,
  Film,
  ImagePlus,
  ShieldCheck,
  LoaderCircle,
} from 'lucide-react'
import { rpc } from './core'
import { cleanReading } from './lensIndex'
import { useApp } from './ui'
type Box = { x: number; y: number; w: number; h: number }
type Caps = { available: boolean; languages: string[]; error: string }
export type Reading = { text: string; lang: string; at?: number; ms: number }
const full = { x: 0, y: 0, w: 1, h: 1 }
const upper = { x: 0, y: 0.055, w: 0.47, h: 0.35 }
function frame(media: HTMLImageElement | HTMLVideoElement, box: Box) {
  const [w, h] =
    media instanceof HTMLVideoElement
      ? [media.videoWidth, media.videoHeight]
      : [media.naturalWidth, media.naturalHeight]
  const a = w * box.w,
    b = h * box.h
  if (!w || !h || a < 16 || b < 12) throw new Error('请框选更大的文字区域')
  const scale = Math.min(2, Math.max(1, 920 / a), 2880 / Math.max(a, b))
  const c = document.createElement('canvas')
  c.width = Math.floor(a * scale)
  c.height = Math.floor(b * scale)
  const ctx = c.getContext('2d', { alpha: false })
  if (!ctx) throw new Error('无法读取选区')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(media, box.x * w, box.y * h, a, b, 0, 0, c.width, c.height)
  const uri = c.toDataURL('image/jpeg', 0.96)
  c.width = c.height = 0
  if (!uri.startsWith('data:image/jpeg;')) throw new Error('当前画面不可用')
  return uri
}
function seek(video: HTMLVideoElement, t: number, signal: AbortSignal) {
  if (!video.seeking && Math.abs(video.currentTime - t) < 0.02 && video.readyState >= 2)
    return Promise.resolve()
  return new Promise<void>((resolve, reject) => {
    const finish = () => {
      clearTimeout(timer)
      video.removeEventListener('seeked', ready)
      signal.removeEventListener('abort', stop)
    }
    const ready = () => {
      finish()
      resolve()
    }
    const stop = () => {
      finish()
      reject(new Error('未能定位到指定时间，请检查录像格式。'))
    }
    const timer = window.setTimeout(stop, 8000)
    signal.addEventListener('abort', stop, { once: true })
    video.addEventListener('seeked', ready, { once: true })
    video.currentTime = t
  })
}
export function LensMedia({
  owner,
  reading,
  onBusy,
  moment,
  hidden,
}: {
  onBusy: (v: boolean) => void
  moment?: { at: number }
  owner: string
  reading: (r: Reading[]) => void
  hidden: boolean
}) {
  const { data, save } = useApp()
  const enabled = data.localVision === true
  const file = useRef<HTMLInputElement>(null),
    image = useRef<HTMLImageElement>(null),
    video = useRef<HTMLVideoElement>(null)
  const drag = useRef<{ x: number; y: number } | undefined>(undefined),
    running = useRef<AbortController | undefined>(undefined)
  const [url, setUrl] = useState(''),
    [movie, film] = useState(false),
    [stamp, watch] = useState(0),
    [duration, end] = useState(0)
  const [box, setBox] = useState<Box>(full),
    [state, setState] = useState(''),
    [ready, loaded] = useState(false),
    [caps, probe] = useState<Caps>(),
    [lang, language] = useState('auto'),
    [busy, doing] = useState(false)
  const [interval, pace] = useState(5)
  const [ratio, resize] = useState(16 / 9)
  function cancel() {
    running.current?.abort()
    setState(running.current ? '已停止后续帧，等待当前识别释放。' : '')
  }
  const choice = useRef(0)
  function clear() {
    choice.current++
    cancel()
    setUrl('')
    loaded(false)
    watch(0)
    end(0)
    reading([])
    setBox(full)
  }
  useEffect(() => {
    if (!enabled) {
      probe(undefined)
      clear()
      return
    }
    let gone = false
    rpc('local-ocr', { op: 'status' })
      .then((s) => {
        if (!gone) probe(s || { available: false, error: '请用 Windows 桌面版识别本地文件。', languages: [] })
      })
      .catch(() => {
        if (!gone) probe({ available: false, error: '无法连接本地识别服务。', languages: [] })
      })
    return () => {
      choice.current++
      gone = true
    }
  }, [enabled])
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url)
      running.current?.abort()
    },
    [url],
  )
  useEffect(() => {
    if (hidden) {
      choice.current++
      video.current?.pause()
      cancel()
    }
  }, [hidden])
  useEffect(() => {
    if (!moment || !video.current) return
    cancel()
    watch(moment.at)
    video.current.currentTime = moment.at
  }, [moment])
  async function choose(f?: File) {
    if (!f) return
    if (!enabled || !caps?.available) return
    const request = ++choice.current
    const isVideo = /^video\/(mp4|webm)$/.test(f.type)
    if (!isVideo && !/^image\/(png|jpeg|webp)$/.test(f.type)) {
      setState('请使用 PNG、JPG、WebP、MP4 或 WebM。')
      return
    }
    if (!isVideo && f.size > 32 * 1024 ** 2) {
      setState('请选择不超过 32 MB 的图片。')
      return
    }
    const valid = isVideo || (await safeImage(f))
    if (request !== choice.current) return
    if (!valid) {
      setState('图片尺寸过大或文件头损坏。请选择 4000 万像素以内的图片。')
      return
    }
    clear()
    film(isVideo)
    setUrl(URL.createObjectURL(f))
  }
  function point(e: PointerEvent<HTMLDivElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    return {
      x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
      y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)),
    }
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const a = drag.current
    if (!a || !e.currentTarget.hasPointerCapture(e.pointerId)) return
    const b = point(e)
    setBox({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) })
  }
  async function scan(batch = false) {
    const v = video.current,
      media = movie ? v : image.current
    if (running.current || !media || busy || !enabled || !ready || !caps?.available) return
    const job = new AbortController()
    running.current = job
    doing(true)
    setState('')
    v?.pause()
    const results: Reading[] = [],
      start = stamp
    const count = batch && v ? Math.min(12, Math.ceil((duration - start) / interval)) : 1
    try {
      for (let i = 0; i < count; i++) {
        const at = start + i * interval
        if (v) {
          setState('正在读取 ' + (i + 1) + ' / ' + count)
          watch(at)
          await seek(v, at, job.signal)
          if (job.signal.aborted) return
        }
        if (job.signal.aborted) return
        const before = performance.now()
        const r = await rpc('local-ocr', { op: 'read', image: frame(media, box), language: lang, owner })
        if (job.signal.aborted) return
        if (!r?.ok && (!batch || !r?.error?.includes('没有识别到文字')))
          throw new Error(r?.error || '无法识别所选内容')
        results.push({
          text: cleanReading(r.text || ''),
          lang: r.language,
          at: v ? at : undefined,
          ms: Math.round(performance.now() - before),
        })
        reading([...results])
      }
      setState(
        batch
          ? '已读取 ' + results.length + ' 帧，' + results.filter((r) => r.text).length + ' 帧有文字'
          : '',
      )
    } catch (err) {
      if (!job.signal.aborted) setState(err instanceof Error ? err.message : '无法读取此文件')
    } finally {
      if (running.current === job) {
        doing(false)
        if (job.signal.aborted) setState('')
        running.current = undefined
      }
    }
  }
  useEffect(() => onBusy(busy), [busy, onBusy])
  const available = enabled && caps?.available
  return (
    <section className="lensMedia">
      <div className="lensLine">
        <h2>
          <ScanText size={17} /> 本地识别
        </h2>
        {enabled && (
          <button className="link" onClick={() => void save('localVision', false)}>
            关闭识别
          </button>
        )}
      </div>
      {!url ? (
        <div
          className={'lensEmpty' + (available ? ' selectable' : '')}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            choose(e.dataTransfer.files[0])
          }}
        >
          <div className="lensGlyph">
            <ImagePlus size={32} strokeWidth={1.4} />
          </div>
          <strong>{enabled ? '选择截图或已有录像' : '从截图找到对应攻略'}</strong>
          <span>
            {!enabled
              ? '只在本机读取你选择的文件，不捕获游戏窗口。'
              : !caps
                ? '检查 Windows 语言支持…'
                : available
                  ? '拖入 PNG、JPG、WebP 图片或 MP4、WebM 录像'
                  : caps.error}
          </span>
          {!enabled ? (
            <button className="primary" onClick={() => void save('localVision', true)}>
              启用本机 OCR
            </button>
          ) : available ? (
            <button className="primary" onClick={() => file.current?.click()}>
              <FolderOpen size={16} /> 选择文件
            </button>
          ) : null}
        </div>
      ) : (
        <>
          <div className="lensPreview">
            <div
              className="lensStage"
              style={{ aspectRatio: String(ratio), width: 'min(100%, ' + ratio * 335 + 'px)' }}
            >
              {movie ? (
                <video
                  ref={video}
                  src={url}
                  preload="auto"
                  playsInline
                  muted
                  onLoadedData={(e) => {
                    const v = e.currentTarget
                    if (!isFinite(v.duration) || !v.videoWidth) {
                      setState('请使用有明确时长的本地录像')
                      return
                    }
                    end(v.duration)
                    resize(v.videoWidth / v.videoHeight)
                    loaded(true)
                  }}
                  onError={() => setState('无法解码此录像，建议使用 H.264 MP4。')}
                />
              ) : (
                <img
                  ref={image}
                  draggable={false}
                  src={url}
                  alt="待识别的图片"
                  onLoad={(e) => {
                    resize(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)
                    loaded(true)
                  }}
                  onError={() => setState('无法打开这张图片。')}
                />
              )}
              <div
                className="lensBrush"
                onPointerDown={(e) => {
                  if (busy || !ready || e.button !== 0) return
                  drag.current = point(e)
                  e.currentTarget.setPointerCapture(e.pointerId)
                }}
                onPointerMove={move}
                onPointerUp={(e) => {
                  move(e)
                  drag.current = undefined
                }}
                onLostPointerCapture={() => {
                  drag.current = undefined
                }}
              >
                <div
                  style={{
                    left: box.x * 100 + '%',
                    top: box.y * 100 + '%',
                    width: box.w * 100 + '%',
                    height: box.h * 100 + '%',
                  }}
                />
              </div>
            </div>
          </div>
          {movie && !!duration && (
            <div className="lensLine lensTime">
              <Film size={16} />
              <input
                aria-label="录像位置"
                disabled={busy}
                type="range"
                min={0}
                max={Math.max(0, duration - 0.03)}
                step={0.1}
                value={stamp}
                onChange={(e) => {
                  watch(+e.target.value)
                  if (video.current) video.current.currentTime = +e.target.value
                }}
              />
              <span>
                {stamp.toFixed(1)} / {duration.toFixed(1)} 秒
              </span>
            </div>
          )}
          <div className="lensActions">
            <button className="btn" disabled={busy} onClick={() => setBox(upper)}>
              <Focus size={15} /> 左上目标
            </button>
            <button className="btn" disabled={busy} onClick={() => setBox(full)}>
              <SquareDashedMousePointer size={15} /> 全图
            </button>
            <select
              aria-label="识别语言"
              value={lang}
              disabled={busy}
              onChange={(e) => language(e.target.value)}
            >
              <option value="auto">自动语言</option>
              {caps?.languages.map((l) => (
                <option key={l} value={l}>
                  {l === 'zh-CN' ? '简体中文' : '英语'}
                </option>
              ))}
            </select>
            <button className="icon" title="更换文件" onClick={() => file.current?.click()} disabled={busy}>
              <FolderOpen size={16} />
            </button>
            <button className="icon" title="移除文件和识别文字" onClick={clear}>
              <Trash2 size={16} />
            </button>
          </div>
          <div className="lensActions">
            {busy ? (
              <button className="btn" onClick={cancel}>
                <LoaderCircle size={15} /> 停止
              </button>
            ) : (
              <button className="primary" disabled={!ready} onClick={() => void scan()}>
                识别选区
              </button>
            )}
            {movie && (
              <>
                <select
                  aria-label="取帧间隔"
                  disabled={busy}
                  value={interval}
                  onChange={(e) => pace(+e.target.value)}
                >
                  {[1, 5, 10, 30, 60].map((x) => (
                    <option key={x} value={x}>
                      {x} 秒间隔
                    </option>
                  ))}
                </select>
                <button className="btn" disabled={busy || !ready} onClick={() => void scan(true)}>
                  从此处分析最多 12 帧
                </button>
              </>
            )}
            {!movie && <small>拖动框选文字，再开始识别</small>}
          </div>
        </>
      )}
      {state && <p role="status">{state}</p>}
      <input
        hidden
        type="file"
        ref={file}
        accept="image/png,image/jpeg,image/webp,video/mp4,video/webm"
        onChange={(e) => {
          choose(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <small className="lensSafety">
        <ShieldCheck size={14} /> 不上传文件和文字，离开识别页后清除
      </small>
    </section>
  )
}

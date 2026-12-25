import { useState } from 'react'
import { rpc } from './core'
import { LinkBtn } from './ui'
import source from './data/field.json'
type Entry = { lines?: string[]; name?: string; edited?: string; error?: string; absent?: boolean }
const modifiers = source.stats as Record<number, (string | number)[][]>
export function PerkNumbers({ hash }: { hash: number }) {
  return <Numbers key={hash} hash={hash} />
}
function Numbers({ hash }: { hash: number }) {
  const [info, show] = useState<Entry>()
  const [busy, wait] = useState(false)
  const values = modifiers[hash]
  return (
    <div className="perkNumbers">
      {values?.length > 0 && (
        <div title="Bungie 定义的固定属性增量，游戏面板可能另有转换">
          {values.map(([name, n], i) => (
            <span key={i}>
              {name} {Number(n) > 0 ? '+' : ''}
              {n}
            </span>
          ))}
        </div>
      )}
      {window.pywebview && (
        <button
          className="link"
          disabled={busy}
          onClick={async () => {
            if (info && !info.error) {
              show(undefined)
              return
            }
            wait(true)
            try {
              show(await rpc('clarity', hash))
            } catch {
              show({ error: '未能读取 Clarity 数据' })
            } finally {
              wait(false)
            }
          }}
        >
          {busy ? '读取中…' : info && !info.error ? '收起社区数据' : '查看 Clarity 实测数据'}
        </button>
      )}
      {info && (
        <section>
          {info.error ||
            (info.absent ? (
              'Clarity 暂未收录这个编号。'
            ) : (
              <>
                <b>{info.name}</b>
                {info.lines?.map((line, i) => (
                  <p key={i}>{line}</p>
                ))}
              </>
            ))}
          <small>
            <LinkBtn url="https://www.d2clarity.com/">Perk data: Clarity</LinkBtn> {info.edited}
          </small>
        </section>
      )}
    </div>
  )
}

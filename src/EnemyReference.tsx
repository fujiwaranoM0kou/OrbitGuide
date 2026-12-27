import { Crosshair, ShieldCheck, Zap, ArrowRightLeft } from 'lucide-react'
import { useState } from 'react'
import type { Item } from './core'
import { LinkBtn, useApp } from './ui'
import { enemySource, type EnemySource } from './enemyTerms'
import './enemyReference.css'

function Facts({ src }: { src: EnemySource }) {
  const official = src.url.startsWith('https://help.bungie.net/')
  const chapter = official ? 'Bungie 帮助' : 'Destinypedia · ' + src.url.split('#')[1].replaceAll('_', ' ')
  return (
    <>
      <dl>
        <div>
          <dt>
            <Zap size={14} />
            攻击特征
          </dt>
          <dd>{src.attack}</dd>
        </div>
        {src.weak && (
          <div className="enWeak">
            <dt>
              <Crosshair size={14} />
              关键部位
            </dt>
            <dd>
              {src.weak} {src.weakUrl && <LinkBtn url={src.weakUrl}>部位来源</LinkBtn>}
            </dd>
          </div>
        )}
        <div>
          <dt>
            <ShieldCheck size={14} />
            {official ? '眩晕手段' : '机制与应对'}
          </dt>
          <dd>{src.mechanic}</dd>
        </div>
      </dl>
      <footer>
        <LinkBtn url={src.url}>{chapter}</LinkBtn>
        <small title="若原站未自动定位，可在页面中搜索这段原文">
          原文关键词 · <span lang="en">{src.proof}</span>
        </small>
      </footer>
    </>
  )
}

export function EnemyReference({ item }: { item: Item }) {
  const { atlas, open } = useApp()
  const [compare, toggle] = useState(false)
  const source = enemySource(item)
  if (!source) return null
  const pairId = item.id.includes('-taken-')
    ? item.id.replace('-taken-', '-')
    : item.id.replace('a-enemy-', 'a-enemy-taken-')
  const pair = atlas.find((t) => t.id === pairId)
  const alt = pair && enemySource(pair)
  const allies = atlas.filter(
    (t) => t.id !== item.id && t.category === '敌人' && t.tags[0] === item.tags[0] && enemySource(t),
  )
  return (
    <section className="enemyRef" aria-label="敌人战斗资料">
      <div className="enHead">
        <strong>战斗资料</strong>
        {pair && alt && (
          <button className="enSwitch" aria-pressed={compare} onClick={() => toggle(!compare)}>
            <ArrowRightLeft size={13} />
            {compare ? '收起对照' : '对照 ' + pair.title}
          </button>
        )}
      </div>
      <Facts src={source} />
      {pair && alt && compare && (
        <section className="enCompare">
          <strong>{pair.title}</strong>
          <Facts src={alt} />
        </section>
      )}
      {allies.length > 0 && (
        <div className="enAllies">
          <span>同类敌人</span>
          {allies.map((t) => (
            <button key={t.id} onClick={() => open(t)}>
              {t.title}
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const load = name => JSON.parse(readFileSync(new URL(`../src/data/${name}.json`, import.meta.url), 'utf8'))
const mappings = load('encounter-steps')
const { drops } = load('field')
const routes = new Map(load('routes').paths.map(route => [route.key, route]))

let count = 0
for (const [key, encounters] of Object.entries(mappings)) {
  const route = routes.get(key)
  assert.ok(route, `Missing route: ${key}`)
  assert.ok(drops[key]?.length, `Missing drop table: ${key}`)
  for (const [title, index] of Object.entries(encounters)) {
    const label = `${key} / ${title} → ${index}`
    assert.ok(drops[key].some(row => row.title === title), label)
    assert.ok(Number.isInteger(index) && index >= 0 && index < route.steps.length, label)
    assert.ok(route.steps[index].text.trim(), label)
    count++
  }
}

// Shared loot, unlocated sources and Volmar's optional quest have no main route step.
const unlinked = new Set(['活动掉落', '收藏来源 · 未定位阶段', 'Volmar, the Tempted'])
for (const [key, rows] of Object.entries(drops)) {
  for (const { title } of rows) {
    assert.equal(Object.hasOwn(mappings[key] ?? {}, title), !unlinked.has(title), `${key} / ${title}`)
  }
}
assert.equal(mappings['pit-of-heresy']['Volmar, the Tempted'], undefined)

for (const [key, title, expected, text] of [
  ['last-wish', 'Queenswalk', 5, '完成“最后一愿”突袭'],
  ['shattered-throne', 'Vorgeth, the Boundless Hunger', 1, '祈愿守护者'],
  ['vault-of-glass', 'The Templar', 2, '圣堂武士'],
  ['pit-of-heresy', 'Necropolis', 0, '墓地'],
  ['pit-of-heresy', 'Chamber of Suffering', 1, '苦难之穹'],
]) {
  const index = mappings[key][title]
  assert.equal(index, expected, title)
  assert.ok(routes.get(key).steps[index].text.includes(text), title)
}

console.log(`Verified ${count} encounter mappings across ${Object.keys(mappings).length} routes.`)

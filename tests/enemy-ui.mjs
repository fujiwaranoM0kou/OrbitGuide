// Real public atlas, ephemeral Edge profile, no requests outside the local app.
import { createServer } from 'vite'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'

const server = await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  logLevel: 'error',
})
await server.listen()
const base = 'http://127.0.0.1:' + server.httpServer.address().port
let browser
try {
  const { withEnemyTerms, enemySource } = await server.ssrLoadModule('/src/enemyTerms.ts')
  const { search } = await server.ssrLoadModule('/src/core.ts')
  const { default: raw } = await server.ssrLoadModule('/src/data/atlas.json')
  const entries = withEnemyTerms(raw.filter((t) => t.category === '敌人'))
  assert.equal(entries.length, 39)
  assert.ok(entries.every((t) => enemySource(t)?.url.startsWith('https://')))
  assert.equal(search(entries, '腹部发光核心', [])[0].id, 'a-enemy-goblin')
  assert.ok(search(entries, '压制手雷', []).some((v) => v.id === 'a-enemy-lightbearer-knight'))
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const page = await browser.newPage({ viewport: { width: 1366, height: 830 } })
  page.setDefaultTimeout(9000)
  const issues = []
  page.on('pageerror', (e) => issues.push(e.message))
  await page.route('**/*', (r) =>
    r
      .request()
      .url()
      .startsWith(base + '/')
      ? r.continue()
      : r.abort(),
  )
  await page.goto(base)
  await page.locator('.hero').waitFor()
  await page.waitForFunction(() => Number(document.body.dataset.atlas) > 0)
  await page.locator('.global input').click()
  await page.getByPlaceholder('搜索攻略、武器、技能…').fill('腹部发光核心')
  await page.locator('.searchlist strong').filter({ hasText: '哥布林' }).first().waitFor()
  await page.locator('.searchlist strong').filter({ hasText: '哥布林' }).first().click()
  const proof = page.locator('.enemyRef')
  await proof.waitFor()
  assert.match(await proof.innerText(), /腹部发光核心/)
  await proof.locator('.enSwitch').click()
  assert.match(await proof.locator('.enCompare').innerText(), /头部/)
  assert.ok((await proof.locator('.enAllies button').count()) > 0)
  await proof.locator('.enAllies button').first().click()
  await page.waitForFunction(() => !document.querySelector('.enCompare'))
  assert.deepEqual(issues, [])
  console.log('39 sources, mechanic search, alternate form comparison and related enemy navigation passed.')
} finally {
  await browser?.close()
  await server.close()
}

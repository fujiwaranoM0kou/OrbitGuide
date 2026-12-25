import { preview } from 'vite'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const server = await preview({ preview: { host: '127.0.0.1', port: 0, open: false }, logLevel: 'error' })
const base = server.resolvedUrls.local[0]
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 850 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.setDefaultTimeout(7500)
  await page.route('**/*', (r) =>
    r.request().url().startsWith(base) || r.request().url().startsWith('data:') ? r.continue() : r.abort(),
  )
  const nav = (title) => page.locator('nav button').filter({ hasText: title }).first().click()
  const shot = async (name) => {
    await page.waitForTimeout(330)
    if (process.env.ORBIT_PREVIEW) await page.screenshot({ path: 'build/final-' + name + '.png' })
  }
  const layout = async () =>
    assert.equal(await page.locator('main').evaluate((el) => el.scrollWidth <= el.clientWidth + 1), true)
  await page.goto(base)
  await page.locator('.hero').waitFor()
  await shot('home')
  await nav('成长路线')
  await page.locator('.jrGrid button').first().waitFor()
  assert.equal(await page.locator('.jrGrid button').count(), 6)
  await page.locator('.jrHero .btn').click()
  assert.match(await page.locator('.jrProgress').innerText(), /1 \/ 21/)
  await page.locator('.jrHero .btn').click()
  await page.getByPlaceholder('查游戏术语、英文名或简称').fill('sunshot')
  await page.locator('.jrItem').first().waitFor()
  await shot('journey')
  await page.locator('.jrItem').first().click()
  await page.locator('.fgFacts').getByText('烈日弹丸催化').waitFor()
  assert.match(await page.locator('.fgFacts').innerText(), /500/)
  await shot('catalyst')
  await nav('游戏图鉴')
  await page.getByText('首领与掉落表', { exact: true }).first().click()
  await page.locator('.fgGear').first().waitFor()
  await shot('encounters')
  await page.getByLabel('检索遭遇战').fill('深岩墓室')
  await page.locator('.fgHeading h2').getByText('深岩墓室').waitFor()
  await page.locator('.fgBar').getByText('武器', { exact: true }).click()
  assert.ok((await page.locator('.fgGear').count()) > 0)
  await page.locator('button.fgGear').first().click()
  await page.locator('.fgFacts').getByText('掉落记录').first().waitFor()
  await nav('探索首页')
  for (const width of [945, 1040, 1440]) {
    await page.setViewportSize({ width, height: 720 })
    await nav('成长路线')
    await layout()
    await nav('游戏图鉴')
    await page.getByText('首领与掉落表', { exact: true }).first().click()
    await page.locator('.fgGear').first().waitFor()
    await layout()
    if (width === 945) await shot('narrow')
  }
  await nav('偏好设置')
  await layout()
  assert.deepEqual(errors, [])
  console.log(
    'Verified journey state, 6 sources, catalyst goals, encounter and weapon links, filters, 945/1040/1440 layouts.',
  )
} finally {
  await browser.close()
  await server.close()
}

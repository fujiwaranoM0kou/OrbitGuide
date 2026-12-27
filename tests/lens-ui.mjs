import assert from 'node:assert/strict'
import { preview } from 'vite'
import { chromium } from 'playwright-core'

const server = await preview({ preview: { host: '127.0.0.1', port: 0, open: false }, logLevel: 'error' })
const base = server.resolvedUrls.local[0]
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 850 }, serviceWorkers: 'block' })
  page.setDefaultTimeout(7500)
  const errors = []
  const external = []
  page.on('pageerror', (error) => errors.push(String(error)))
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin === new URL(base).origin || url.protocol === 'data:') return route.continue()
    external.push(url.origin)
    return route.abort()
  })
  await page.routeWebSocket('**/*', (socket) => {
    external.push(new URL(socket.url()).origin)
    return socket.close()
  })

  const lens = page.locator('.lens')
  const input = lens.getByLabel('任务文字', { exact: true })
  const scope = lens.getByLabel('检索范围')
  const hits = lens.locator('.lensHit')
  const button = (name) => lens.getByRole('button', { name, exact: true })
  const openLens = async () => {
    await page.locator('nav button').filter({hasText:'目标识别'}).click()
    await lens.getByRole('heading', { name: '目标识别' }).waitFor()
    await lens.getByText('等待任务文字').waitFor()
    assert.equal(await input.inputValue(), '')
    assert.equal(await scope.inputValue(), '')
    assert.equal(await lens.locator('.lensChosen, .lensHit').count(), 0)
  }
  const layout = async () => {
    for (const selector of ['main', '.lens', '.lensFind']) {
      assert.ok(await page.locator(selector).evaluate((el) => el.scrollWidth <= el.clientWidth + 1), selector)
    }
  }
  const shot = async (name) => {
    if (process.env.ORBIT_PREVIEW === '1')
      await page.screenshot({ path: 'build/' + name + '.png', animations: 'disabled' })
  }

  await page.goto(base)
  await page.locator('.hero').waitFor()
  await page.getByText('尚未登录', { exact: true }).first().waitFor()
  await openLens()
  await shot('lens5')
  const quest = '与火星上飞地内的艾可拉交谈。'
  await input.fill(quest)
  await lens.getByText('多个步骤相似，需确认').waitFor()
  await hits.nth(1).waitFor()
  assert.equal(await hits.count(), 2)
  assert.deepEqual(await hits.locator('strong').allTextContents(), [quest, quest])
  await shot('lens5-hit')
  await lens.getByRole('button', { name: /查看其他候选/ }).click()
  assert.equal(await hits.filter({ hasText: quest }).count(), 6)

  await page.setViewportSize({ width: 945, height: 720 })
  await button('支持范围').click()
  const rows = lens.locator('tbody tr')
  assert.equal(await rows.count(), await scope.locator('optgroup option').count())
  await layout()
  await rows.getByRole('button', { name: '邪姬魅影', exact: true }).click()
  assert.equal(await scope.inputValue(), 'witch-ritual')
  await button('都不对').click()
  await lens.getByText(/已忽略本次候选/).waitFor()
  assert.equal(await hits.count(), 0)
  await lens.getByLabel('手选步骤').selectOption('0')
  await lens.locator('.lensChosen').getByText('完成“到来”任务。').waitFor()
  await layout()
  await button('撤销选择').click()
  await lens.getByLabel('手选步骤').waitFor()
  assert.equal(await lens.locator('.lensChosen').count(), 0)
  assert.equal(await input.inputValue(), quest)

  await input.fill('Speak with Shaw Han')
  await lens.getByText('未找到对应步骤').waitFor()
  await scope.selectOption('beyond-light')
  const target = '到草原与韩潇交谈。'
  await hits.getByText(target).waitFor()
  assert.equal(await hits.count(), 1)
  await hits.click()
  await lens.locator('.lensChosen').getByText(target).waitFor()
  await button('打开这一步').click()
  await page.locator('.path-reader .path-objective').getByText(target).waitFor()
  await page.keyboard.press('Escape')
  await lens.waitFor()
  await page.locator('nav button').filter({ hasText: '探索首页' }).first().click()
  await page.locator('.hero').waitFor()
  await openLens()
  await layout()
  assert.deepEqual(external, [])
  assert.deepEqual(errors, [])
  console.log(
    'Verified offline Lens shortcut, coverage, bilingual matching, rejection, manual selection, undo, guide, narrow layout and reset.',
  )
} finally {
  await browser.close()
  await server.close()
}

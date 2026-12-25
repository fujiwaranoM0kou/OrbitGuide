// Isolated dev-server smoke test. No game client, API credentials or desktop IPC.
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'

const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
await server.listen()
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1410, height: 928 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(6000)
  // Allow for the initial Vite transform without extending interaction timeouts.
  page.setDefaultNavigationTimeout(30000)
  await page.route('https://**/*', (route) => route.abort())
  const click = (name) => page.getByText(name, { exact: true }).first().click()
  const input = (label) => page.getByLabel(label, { exact: true })
  const launch = () => page.locator('nav').getByText('配装实验室').first().click()
  await page.goto(server.resolvedUrls.local[0])
  await launch()
  await click('新方案')
  await input('方案名').fill('逐发验证')
  await click('选择动能武器')
  await page.locator('.picker input').fill('命运终结者')
  await page.locator('.picker .rowbtn').getByText('命运终结者', { exact: true }).first().click()
  await click('护甲属性')
  await input('武器目标').fill('175')
  await input('头盔武器').fill('65')
  assert.match(await page.locator('.labGoals').innerText(), /还差 110/)
  await click('增益模拟')
  await page.locator('.calc input').first().fill('10000')
  for (const text of ['焕光 20%', '光焰之井 25%', '削弱 15%', '三层 22%']) await click(text)
  assert.equal((await page.locator('.calc h1').innerText()).replace(/,/g, ''), '17538')
  await page.locator('.labTrigger').filter({ hasText: '光焰之井' }).getByLabel('持续（秒）').fill('1')
  await click('输出时间轴')
  await input('带入图鉴面板').selectOption('a-4184168210')
  assert.equal(await input('射速（发/分）').inputValue(), '140')
  assert.equal(await input('弹匣容量（发）').inputValue(), '10')
  await input('射速（发/分）').fill('60')
  await input('弹匣容量（发）').fill('2')
  await input('无限备弹').uncheck()
  await input('额外备弹（发）').fill('1')
  await input('换弹间隔（秒）').fill('1.5')
  await input('输出窗口（秒）').fill('5')
  const chart = page.locator('.labChart')
  assert.match(await chart.innerText(), /51,?210/)
  await input('查看第几发').fill('3')
  assert.match(await chart.innerText(), /2.5 秒/)
  assert.match(await chart.innerText(), /焕光/)
  assert.doesNotMatch(await chart.innerText(), /光焰之井/)
  await click('保存')
  await click('复制方案')
  await input('基础单发伤害').fill('20000')
  await click('方案对比')
  assert.match(await page.locator('.labCompare table').innerText(), /\+100.0%/)
  await click('增益模拟')
  await input('武器特性预设').selectOption('3078487919')
  assert.match(await page.locator('.labPerk').innerText(), /首发无加成/)
  await page.reload()
  await launch()
  await click('输出时间轴')
  assert.equal(await input('方案名').inputValue(), '逐发验证')
  assert.equal(await input('换弹间隔（秒）').inputValue(), '1.5')
  assert.match(await chart.innerText(), /光焰之井/)
  for (const width of [1410, 1040]) {
    await page.setViewportSize({ width, height: 860 })
    for (const tab of ['增益模拟', '输出时间轴', '方案对比']) {
      await click(tab)
      assert.ok(
        await page.locator('main').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        tab + ' at ' + width,
      )
      if (process.env.ORBIT_LAB_PREVIEW && tab !== '方案对比') {
        await page.waitForTimeout(400)
        await page.screenshot({ path: process.env.ORBIT_LAB_PREVIEW + '/' + width + '-' + tab + '.png' })
      }
    }
  }
  assert.deepEqual(errors, [])
  console.log(
    'Workshop smoke passed: gear, armor goals, 17538, timing, ammo, snapshot, persistence and widths.',
  )
} finally {
  await browser.close()
  await server.close()
}

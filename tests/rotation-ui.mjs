// Local browser only. The simulation uses entered measurements and never signs in.
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
await server.listen()
let browser
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const page = await browser.newPage({ viewport: { width: 1410, height: 928 } })
  page.setDefaultNavigationTimeout(30000)
  page.setDefaultTimeout(9000)
  const base = 'http://127.0.0.1:' + server.httpServer.address().port
  await page.route('**/*', (r) =>
    r
      .request()
      .url()
      .startsWith(base + '/')
      ? r.continue()
      : r.abort(),
  )
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const label = (t) => page.getByLabel(t, { exact: true })
  const click = (t) => page.getByText(t, { exact: true }).first().click()
  const fill = async (t, n) => label(t).fill(String(n))
  const score = async () => await page.locator('.cycleScores b').allTextContents()
  const snap = async (name) => {
    const box = page.locator('.cycleLab')
    assert.ok(await box.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    assert.ok(await page.locator('main').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    if (process.env.ORBIT_LAB_PREVIEW) {
      const size = page.viewportSize()
      await page.setViewportSize({ ...size, height: 2450 })
      await box.screenshot({
        path: process.env.ORBIT_LAB_PREVIEW + '/' + name + '.png',
        animations: 'disabled',
      })
      await page.setViewportSize(size)
    }
  }
  const launch = async () => {
    await page.locator('nav').getByText('配装实验室').first().click()
    await click('输出循环')
  }
  await page.goto(base + '/')
  await launch()
  await fill('方案名', '测试循环')
  await fill('循环窗口（秒）', 4)
  await label('追加动能武器').click()
  await fill('匣内射速（发/分）', 60)
  await fill('弹匣（发）', 2)
  await fill('身体伤害实测值', 260)
  await page.locator('.cycleEditor summary').filter({ hasText: '反算基础伤害' }).click()
  await fill('同条件命中数', 2)
  await fill('实测时已知总倍率', 1.3)
  await page.locator('.cycleEditor summary').filter({ hasText: '反算基础伤害' }).click()
  await fill('起手 / 切入（秒）', 0.25)
  await label('追加手雷').click()
  await fill('技能直接伤害', 170)
  await fill('施放后摇（秒）', 0.5)
  await fill('单次充能（秒）', 3)
  await fill('目标生命值', 300)
  assert.deepEqual(await score(), ['540', '135', '1.25 秒'])
  await label('动作前移').click()
  assert.deepEqual(await score(), ['540', '135', '1.75 秒'])
  await label('动作后移').click()
  await page.locator('.cycleContributions button').last().click()
  assert.equal(await label('查看循环事件').getAttribute('max'), '2')
  await click('显示全部')
  await label('下一个事件').click()
  assert.equal(await label('查看循环事件').inputValue(), '2')
  await snap('cycle-wide')
  await page.setViewportSize({ width: 950, height: 850 })
  await snap('cycle-compact')
  await click('PvP')
  assert.equal(await page.locator('.cycleSequence button').count(), 0)
  await fill('对手生命值', 200)
  await fill('额外护盾', 50)
  await fill('目标减伤（%）', 20)
  await label('追加能量武器').click()
  await fill('身体伤害实测值', 100)
  await fill('精准基础伤害', 140)
  await fill('命中序列', '212')
  await fill('匣内射速（发/分）', 60)
  await fill('弹匣（发）', 3)
  await fill('本动作发数', 3)
  assert.deepEqual(await score(), ['304', '20.27', '2 秒', '2 秒'])
  assert.equal(await label('套用增益模拟').count(), 0)
  await snap('cycle-pvp')
  await click('保存')
  await click('复制方案')
  await fill('精准基础伤害', 150)
  await click('方案对比')
  const comparison = await page.locator('.labCompare table').innerText()
  assert.match(comparison, /输出循环 · PvP/)
  assert.match(comparison, /输出循环 · PvE/)
  assert.match(comparison, /\+5\.3%/)
  await page.reload()
  await launch()
  assert.equal(await label('方案名').inputValue(), '测试循环')
  assert.deepEqual(await score(), ['304', '20.27', '2 秒', '2 秒'])
  await click('PvE')
  assert.deepEqual(await score(), ['540', '135', '1.25 秒'])
  await click('移出循环')
  assert.deepEqual(await score(), ['340', '85', '3 秒'])
  await page.locator('summary').filter({ hasText: '技能联动' }).click()
  await fill('实测加成（%）', 20)
  await fill('效果持续（秒）', 2)
  await label('追加动能武器').click()
  assert.deepEqual(await score(), ['580', '145', '1.75 秒'])
  await page.locator('summary').filter({ hasText: '弹道、延迟爆炸' }).click()
  await fill('爆炸基础伤害', 50)
  await fill('引信（秒）', 1)
  assert.deepEqual(await score(), ['700', '175', '1.75 秒'])
  assert.deepEqual(errors, [])
  console.log(
    'Cycle UI verified: calibration, edits, skill recharge, mode isolation, hit pattern, per-source log, comparison and local save.',
  )
} finally {
  await browser?.close()
  await server.close()
}

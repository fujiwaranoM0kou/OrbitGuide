import { createServer } from 'node:http'
import { readFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
const folder = 'previews'
await mkdir(folder, { recursive: true })
const host = createServer(async (req, res) => {
  const target = path.resolve(
    'dist',
    '.' + new URL(req.url, 'http://localhost').pathname.replace(/^\/$/, '/index.html'),
  )
  try {
    if (!target.startsWith(path.resolve('dist') + path.sep)) throw Error()
    res.setHeader(
      'content-type',
      {
        '.js': 'text/javascript',
        '.json': 'application/json',
        '.css': 'text/css',
        '.svg': 'image/svg+xml',
        '.html': 'text/html;charset=utf-8',
        '.jpg': 'image/jpeg',
      }[path.extname(target)] || 'application/octet-stream',
    )
    res.end(await readFile(target))
  } catch {
    res.writeHead(404)
    res.end()
  }
})
await new Promise((r) => host.listen(0, 'localhost', r))
const url = 'http://localhost:' + host.address().port + '/'
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const page = await browser.newPage({ viewport: { width: 1410, height: 928 } })
page.setDefaultTimeout(4500)
const errors = []
page.on('pageerror', (e) => {
  console.error(e)
  errors.push(e.message)
})
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().includes('Failed to load resource'))
    console.error(m.text().slice(0, 190))
})
const shot = async (name) => {
  await page.waitForTimeout(620)
  await page.screenshot({ path: folder + '/' + name + '.png', timeout: 7000 })
}
const txt = (s) => page.getByText(s, { exact: true }).first()
const nav = (s) => page.locator('nav').getByText(s).first().click()
const search = async (q) => {
  await page.keyboard.press('Control+k')
  await page.locator('.global input').fill(q)
  await page.waitForTimeout(130)
  let v = await page.locator('.searchlist strong').allTextContents()
  console.log(q, v.slice(0, 3))
  return v
}
try {
  await page.goto(url)
  await page.waitForFunction(() => Number(document.body.dataset.atlas) === 5945)
  await shot('home')
  await nav('我的守护者')
  await page.locator('.callback code').waitFor()
  await shot('connection')
  await nav('商店轮换')
  await txt('连接 Bungie').waitFor()
  assert.equal(await page.locator('.goods').count(), 0)
  await shot('shop')
  await nav('接口中心')
  await page.locator('.api-list button').first().waitFor()
  await shot('api')
  await page.getByLabel('接口分类').selectOption('all')
  assert.equal(await page.locator('.api-list button').count(), 94)
  await page.getByRole('button', { name: /仅看可查询/ }).click()
  assert.equal(await page.locator('.api-list button').count(), 135)
  await nav('关卡攻略')
  await shot('library')
  const dates = () => page.locator('.card .meta span:first-child').allTextContents()
  const first = await dates()
  assert.deepEqual(first, [...first].sort().reverse())
  await page.getByLabel('排序方式').selectOption('最早发布')
  const older = await dates()
  assert.deepEqual(older, [...older].sort())
  const find = async (term) => {
    await page.locator('.filter input').fill(term)
    await page.waitForTimeout(190)
  }
  await find('玻璃宝库的完全攻略指南')
  const card = page.locator('.cardface').first()
  await card.click()
  await txt('阅读原文').waitFor()
  await txt('S').click()
  await txt('返回').click()
  await find('')
  await page.getByLabel('Tier 筛选').selectOption('S')
  assert.equal(await page.locator('.cardface').count(), 1)
  await page.reload()
  await nav('关卡攻略')
  await page.getByLabel('排序方式').selectOption('我的 Tier')
  assert.match(await card.innerText(), /玻璃宝库/)
  await card.click()
  await shot('guide')
  if (process.argv.includes('--online')) {
    await txt('阅读原文').click()
    const source = page.frameLocator('iframe[title="原站图文"]')
    await source.locator('h1').filter({ hasText: '玻璃宝库' }).first().waitFor({ timeout: 20000 })
    console.log('Original article loaded')
  }
  await txt('返回').click()
  await nav('配装攻略')
  await page.getByLabel('Tier 筛选').selectOption('原作有标注')
  assert.match(await card.innerText(), /T0/)
  await page.getByLabel('Tier 筛选').selectOption('全部')
  await shot('builds')
  await nav('配装实验室')
  await txt('新方案').click()
  await txt('增益模拟').click()
  await page.locator('.calc input').first().fill('10000')
  for (const t of ['焕光 20%', '光焰之井 25%', '削弱 15%', '三层 22%']) await txt(t).click()
  assert.equal((await page.locator('.calc h1').innerText()).replace(/,/g, ''), '17538')
  await shot('lab')
  await nav('游戏图鉴')
  await page.locator('.chips').getByText('敌人', { exact: true }).click()
  await find('屏障')
  await page.locator('.entry').first().locator('button').first().click()
  await shot('enemy')
  for (const [q, hit] of [
    ['xklr', '虚空猎'],
    ['bolibaoku', '玻璃宝库'],
    ['狼头', '加拉尔号角'],
    ['gjallarhron', '加拉尔号角'],
    ['raid', '命运'],
  ]) {
    const result = await search(q)
    assert(result.some((n) => n.includes(hit)))
  }
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1024, height: 680 })
  await nav('探索首页')
  await shot('notebook')
  await page.setViewportSize({ width: 416, height: 630 })
  await page.goto(url + '?mini=1')
  await search('预言全攻略详解')
  await page.keyboard.press('Enter')
  await txt('播放').waitFor()
  await shot('mini')
  assert.equal(
    await page.evaluate(
      () => document.querySelector('main').scrollWidth > document.querySelector('main').clientWidth,
    ),
    false,
  )
  if (process.argv.includes('--online')) {
    await txt('播放').click()
    await page.frameLocator('iframe').locator('video').first().waitFor({ state: 'attached', timeout: 22000 })
    console.log('Bilibili player connected')
  }
  assert.equal(errors.length, 0)
  console.log('PASS')
} catch (e) {
  console.error(e)
  await shot('error')
  process.exitCode = 1
} finally {
  await browser.close()
  host.close()
}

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
  await nav('保险库')
  await page.locator('.vaultGate').waitFor()
  assert.equal(await page.locator('.vaultTile').count(), 0)
  await txt('前往我的守护者').click()
  await page.locator('.callback code').waitFor()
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
  const category = (title) => page.locator('.chips').getByText(title, { exact: true }).click()
  await category('武器')
  await find('命运终结者')
  const item = (title) => page.locator('.entry').getByText(title, { exact: true }).first()
  const filterPerk = page.getByLabel('按词条筛选')
  await filterPerk.fill('动能震颤 高爆载荷')
  await item('命运终结者').waitFor({ state: 'hidden' })
  await filterPerk.fill('动能震颤 杀戮弹匣')
  assert.equal(await item('命运终结者').count(), 0)
  await filterPerk.fill('动能震颤 萤火虫')
  await item('命运终结者').click()
  const pool = page.locator('.perkPools')
  const choice = (name) => pool.getByRole('button', { name, exact: true })
  const countPerks = () => pool.locator('.perkOptions button').count()
  await choice('动能震颤').click()
  await choice('萤火虫').click()
  assert.equal(await countPerks(), 18)
  assert.equal(await pool.locator('.perkText').count(), 2)
  assert.match(await pool.innerText(), /冲击波/)
  await pool.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await shot('perk-pools')
  await choice('查看强化版').click()
  await choice('动能震颤').click()
  assert.match(await pool.innerText(), /普通效果/)
  await choice('部件').click()
  await choice('箭头制退器').click()
  assert.match(await pool.innerText(), /后坐力/)
  await choice('固有与原始').click()
  await choice('失时弹匣').waitFor()
  await page.getByLabel('切换词条版本').selectOption('1')
  await choice('杀戮弹匣').waitFor()
  assert.equal(await choice('动能震颤').count(), 0)
  assert.equal(await countPerks(), 12)
  await txt('返回').click()
  await category('装备')
  await find('相对主义')
  await filterPerk.fill('卡利班之灵 骗徒之灵')
  await item('相对主义').click()
  await choice('卡利班之灵').click()
  await choice('骗徒之灵').click()
  assert.equal(await countPerks(), 16)
  assert.match(await pool.innerText(), /64 种组合/)
  await pool.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await shot('perk-armor')
  await txt('返回').click()
  await filterPerk.fill('')
  await find('星界夜鹰')
  await item('星界夜鹰').click()
  await choice('鹰眼骇客').click()
  assert.match(await pool.innerText(), /黄金枪/)
  await choice('护甲原型').click()
  await choice('掷雷手').click()
  assert.match(await pool.innerText(), /主要属性/)
  await choice('可装模组').click()
  await choice('生命值模组').click()
  assert.equal(await choice('鹰眼骇客').count(), 0)
  await txt('返回').click()
  await category('敌人')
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
  {
    await page.setViewportSize({ width: 1410, height: 928 })

    await nav('副本导航')
    const cards = page.locator('.path-card')
    await cards.nth(11).waitFor()
    assert.equal(await cards.count(), 12)
    await shot('routes')
    await cards.filter({ hasText: '邪姬魅影' }).click()
    const toc = page.locator('.path-list button')
    assert.equal(await toc.count(), 24)
    await toc.nth(5).click()
    const objective = page.locator('.path-objective')
    assert.match(await objective.innerText(), /完成“机灵”任务/)
    await txt('标为完成').click()
    await shot('route-stage')
    await page.locator('.path-play').click()
    const iframe = page.locator('.path-player iframe')
    assert.match(await iframe.getAttribute('src'), /BV1GZ4y1B7Ef&page=8/)
    await page.evaluate(() => window.orbitEvent('pause'))
    await iframe.waitFor({ state: 'detached' })
    await page.locator('.path-work-link').first().click()
    await page.locator('.reader .actions button').first().click()
    await txt('已完成').waitFor()
    await page.locator('.path-top [title=返回]').first().click()
    await page.locator('.path-book .chips button').filter({ hasText: '地牢' }).click()
    assert.equal(await cards.count(), 11)
    await cards.filter({ hasText: '分离教义' }).click()
    await txt('溺水迷宫').click()
    assert.equal(await toc.count(), 11)
    await shot('labyrinth')
    await page.locator('.path-top [title=返回]').first().click()
    await page.locator('.path-banner h1').getByText('分离教义').waitFor()
    for (const [q, hit] of [
      ['救赎的边缘老四', '真理'],
      ['邪姬魅影 主线 第3步', '交流'],
      ['守护者的诞生 第8步', '冷启动'],
      ['卡丽', '最后一愿'],
    ]) {
      assert((await search(q))[0]?.includes(hit))
      await page.keyboard.press('Escape')
    }
    await search('救赎的边缘老四')
    await page.keyboard.press('Enter')
    assert.match(await objective.innerText(), /真理遭遇战/)
    await page.setViewportSize({ width: 416, height: 630 })
    await page.goto(url + '?mini=1')
    await shot('route-mini-home')
    await page.locator('.path-resume').click()
    assert.match(await objective.innerText(), /真理遭遇战/)
    await page.locator('.path-note-add').click()
    await page.locator('.path-note-edit textarea').fill('真理')
    await txt('保存提示').click()
    await txt('精简').click()
    await page.setViewportSize({ width: 335, height: 380 })
    await page.locator('.path-note').waitFor()
    await page.evaluate(() => window.orbitEvent('next'))
    await page.locator('.path-focused p').getByText('完成见证者遭遇战').waitFor()
    await page.evaluate(() => window.orbitEvent('prev'))
    await page.locator('.path-note').waitFor()
    await shot('route-focus')
    await txt('展开').click()
    await page.evaluate(() => window.orbitEvent('search'))
    await txt('解谜攻略').click()
    assert.equal(await cards.count(), 14)
    await page.setViewportSize({ width: 416, height: 630 })
    await shot('route-puzzles')
    await cards.filter({ hasText: '神性' }).click()
    await txt('目录').click()
    await toc.nth(5).click()
    await shot('route-hud')
    await page.locator('.path-play').click()
    assert.match(await iframe.getAttribute('src'), /BV1RJ411V71e&page=3/)
    await page.evaluate(() => window.orbitEvent('pause'))
    await iframe.waitFor({ state: 'detached' })
    await page.setViewportSize({ width: 335, height: 380 })
    assert(await page.locator('main').evaluate((e) => e.scrollWidth <= e.clientWidth))
    assert.deepEqual(errors, [])
  }
  await page.setViewportSize({ width: 416, height: 630 })
  await page.goto(url + '?mini=1')
  await search('命运终结者')
  await page.keyboard.press('Enter')
  await choice('动能震颤').click()
  await shot('perk-mini')
  assert.equal(await pool.evaluate((el) => el.scrollWidth > el.clientWidth), false)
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

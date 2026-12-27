// Run from OrbitGuide with node tests/vault-ui.mjs. No real account or external requests.
import assert from 'node:assert/strict'
import { verifyGuideHealth } from './guide_health_ui.mjs'
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
const profile = JSON.parse(
  execFileSync(
    process.platform === 'win32' ? '.venv/Scripts/python.exe' : 'python3',
    [
      '-B',
      '-X',
      'utf8',
      '-c',
      'from tests.test_vault import fixture; import json; print(json.dumps(fixture()))',
    ],
    { encoding: 'utf8' },
  ),
)
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
await server.listen()
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1410, height: 928 } })
  page.setDefaultTimeout(10000)
  page.setDefaultNavigationTimeout(30000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port
  await page.route('**/*', (route) =>
    route
      .request()
      .url()
      .startsWith(origin + '/')
      ? route.continue()
      : route.abort(),
  )
  await page.addInitScript(
    ({ profile }) => {
      const status = { ...profile.wishlist, checked: 0, busy: false, enabled: false }
      window.operations = []
      window.marked = {}
      window.views = {}
      window.addArmor = () => {
        profile = { ...profile, items: [...profile.items] }
        for (const [n, slot] of ['头盔', '臂铠', '胸部护甲', '腿部护甲', '职业护甲'].entries()) {
          profile.items.push({
            name: 'armor ' + n,
            instanceId: 'a' + n,
            hash: n + 101,
            location: '仓库',
            category: '装备',
            role: '猎人',
            slot,
            quantity: 1,
            transferStatus: 0,
            slotCapacity: 10,
            tier: '传说',
            stats: { 武器: 20, 手雷: 15 },
            perks: [],
            tags: [],
          })
        }
        profile.vaultUsed = profile.vaultCapacity
        window.orbitEvent('account')
      }
      window.table = ''
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (value) => {
            window.table = value
          },
        },
      })
      window.pywebview = {
        api: {
          rpc: async (action, data) => {
            if (action === 'boot') return { data: { reduce: true }, mini: false, keyError: '' }
            if (action === 'market') return { busy: false, error: '' }
            if (action === 'account')
              return {
                profile,
                signed: !location.search,
                cached: !!location.search,
                selected: '991',
                updated: '2026-01-01T12:00:00Z',
                busy: false,
              }
            if (action === 'wishlist') {
              if (data.action === 'schedule') status.enabled = data.enabled
              if (data.action === 'refresh') status.checked = 1700000000
              return { ...status }
            }
            if (action === 'save' && data.key === 'vaultMarks') {
              window.marked = data.value
              return ''
            }
            if (action === 'save' && data.key === 'vaultViews') {
              window.views = data.value
              return ''
            }
            if (action === 'save' && ['vaultGoals', 'vaultSets'].includes(data.key)) {
              window[data.key] = data.value
              return ''
            }
            if (action === 'equipment' || action === 'bungie') window.operations.push(action)
            return null
          },
        },
      }
    },
    { profile },
  )
  const click = (label) => page.getByText(label, { exact: true }).first().click()
  const tiles = page.locator('.vaultTile')
  const box = page.getByLabel('搜索库存')
  async function open(suffix = '') {
    await page.goto(origin + '/' + suffix)
    await page.waitForFunction(() => Number(document.body.dataset.atlas) > 0)
    await page.locator('nav').getByText('保险库').first().click()
    await tiles.first().waitFor()
    assert.equal(await tiles.count(), 5)
  }
  async function filter(term, count) {
    await box.fill(term)
    await page.waitForFunction((n) => document.querySelectorAll('.vaultTile').length === n, count)
  }
  const checkWidth = async () => {
    assert.equal(await page.locator('main').evaluate((el) => el.scrollWidth > el.clientWidth + 1), false)
  }
  const shot = async (mode) => {
    if (process.argv.includes('--' + mode))
      console.log((await page.screenshot({ type: 'jpeg', quality: 72 })).toString('base64'))
  }
  await open()
  await checkWidth()
  if (process.argv.includes('--projects')) {
    await page.setViewportSize({ width: 945, height: 705 })
    await click('目标武器')
    await page.getByLabel('查找目标武器').fill('2366022261')
    await page.getByLabel('选择武器版本').selectOption('2366022261')
    await page.getByLabel('目标插槽 4', { exact: true }).selectOption('968510818')
    await page.getByLabel('目标插槽 5', { exact: true }).selectOption('2594592626')
    await click('追踪此组合')
    await page.getByText('已达成 · 1 件').waitFor()
    assert.equal(await page.evaluate(() => window.vaultGoals[0].perks.length), 2)
    await filter('is:goal', 1)
    await checkWidth()
    await click('我的套装')
    await page.getByLabel('套装 动能武器').selectOption('2')
    await page.getByLabel('本机套装名称').fill('预览穿戴')
    await click('保存本机套装')
    await page.getByText('预览穿戴 · 1 件').waitFor()
    await filter('is:set', 1)
    await click('预览应用')
    await page.getByText('转移 0 件 · 穿戴 1 件 · 插槽 0 项 · 写入 1 次').waitFor()
    await checkWidth()
    await click('同类比较')
    await page.locator('.vjChoice input').nth(0).check()
    await page.locator('.vjChoice input').nth(1).check()
    await click('并排对比')
    await page.getByText('完整组合适用玩法').waitFor()
    await page.keyboard.press('Escape')
    await checkWidth()
    assert.deepEqual(await page.evaluate(() => window.operations), [])
    await open()
    console.error('Vault projects UI passed: exact perk goal, stored instance set, preview and comparison.')
  }
  await shot('board')
  await page.locator('nav').getByText('我的守护者').first().click()
  await page.getByLabel('搜索已有物品').fill('T0')
  await page.locator('.gd-list > button').first().click()
  await page.getByLabel('装备阶级 T0').waitFor()
  await page.locator('.wdPlug').first().click()
  await page.locator('.wdReadout').waitFor()
  await checkWidth()
  await page.locator('nav').getByText('保险库').first().click()
  await tiles.first().waitFor()
  await filter('t5', 1)
  await filter('tier:0', 1)
  await filter('', 5)
  await filter('is:godroll is:switch', 1)
  await tiles.first().click()
  await page.getByLabel('装备阶级 T0').waitFor()
  assert.ok((await page.locator('.wdPlug').count()) >= 4)
  await page.locator('.wdPlug').last().click()
  assert.ok(await page.locator('.wdReadout').isVisible())
  if (process.argv.includes('--inspect')) await page.screenshot({ path: 'build/weapon232.png' })
  await page.locator('.wdWishlist summary').first().click()
  assert.equal(await page.locator('.rollParts').getByText('强化等效').count(), 2)
  assert.equal(await page.locator('.rollMatrix thead th').count(), 3)
  assert.equal(await page.locator('.rollDifference').count(), 3)
  await click('仅看差异')
  assert.equal(await page.locator('.rollMatrix tbody tr').count(), 4)
  await shot('detail')
  await page.locator('.rollMatrix .link').click()
  await page.locator('.wdWishlist:not([open]) > summary').click()
  await page.locator('.rollLine button.roll-compare').click()
  assert.match(await page.locator('.gd-comparison').innerText(), /对比武器 · 同版/)
  await page.keyboard.press('Escape')
  await filter('is:compare', 1)
  await filter('is:trashlist', 1)
  await filter('is:protected', 1)
  await filter('is:sameversion', 4)
  await filter('is:dupe', 5)
  await filter('hash:2366022261', 2)
  await filter('active:箭头制退器 available:受控连射', 1)
  await filter('enhanced:箭头制退器 available:受控连射', 1)
  await filter('enhanced:箭头制退器 active:箭头制退器', 0)
  await filter('is:ready', 0)
  await filter('', 5)
  await click('进阶筛选')
  await page.getByLabel('完整推荐来源').selectOption('aegis')
  assert.equal(await tiles.count(), 0)
  await page.getByLabel('完整推荐来源').selectOption('dim')
  assert.equal(await tiles.count(), 1)
  await click('批量管理')
  await click('全选可标记物品')
  await page.locator('.vaultBatch').getByText('星标', { exact: true }).click()
  assert.deepEqual(await page.evaluate(() => window.marked), { 1: 'star' })
  await page.locator('.vaultBatch').getByText('复制筛选结果', { exact: false }).click()
  const table = await page.evaluate(() => window.table)
  assert.equal(table.split('\r\n').length, 2)
  assert.match(table, /星标/)
  assert.match(table, /#L42910/)
  assert.doesNotMatch(table, /991\/1/)
  await click('退出多选')
  await click('清除筛选')
  await filter('is:starred', 1)
  await page.locator('.vaultTips').getByText('智能收藏').click()
  await page.getByLabel('筛选收藏名').fill('我的星标')
  await click('收藏筛选')
  await click('清除筛选')
  await click('我的星标')
  assert.equal(await box.inputValue(), 'is:starred')
  await page.locator('.vaultTips').getByText('智能收藏').click()
  await click('清除筛选')
  await click('批量管理')
  await click('全选可标记物品')
  await page.locator('.vaultBatch').getByText('对比武器', { exact: false }).click()
  assert.equal(await page.locator('.vpTable thead button').count(), 5)
  await page.locator('.vpTable thead button').nth(1).click()
  await page.locator('.vpSheet').getByText('仅看差异').click()
  if (process.argv.includes('--gear')) await page.screenshot({ path: 'build/vaultCompare.png' })
  await page.keyboard.press('Escape')
  await click('批量锁定')
  assert.match(await page.locator('.vpSheet').innerText(), /锁定 · 4 件/)
  await page.locator('.vpStack button').first().click()
  assert.match(await page.locator('.vpSheet').innerText(), /锁定 · 3 件/)
  await page.keyboard.press('Escape')
  await click('预览转移')
  assert.match(await page.locator('.vpSheet').innerText(), /转移到保险库 · 1 件/)
  await page.keyboard.press('Escape')
  await click('退出多选')
  await page.evaluate(() => window.addArmor())
  await page.waitForFunction(() => document.querySelectorAll('.vaultTile').length === 10)
  await click('护甲优化')
  await page.getByLabel('武器最低点数').fill('110')
  await page.getByLabel('手雷最低点数').fill('75')
  await click('计算推荐')
  await page.locator('.vpPicks').waitFor()
  assert.match(await page.locator('.vpArmor').innerText(), /缺 10/)
  assert.equal(await page.locator('.vpPicks button').count(), 5)
  if (process.argv.includes('--gear')) await page.screenshot({ path: 'build/vaultArmor.png' })
  await page.setViewportSize({ width: 930, height: 600 })
  await checkWidth()
  await click('整理空间')
  await page.getByLabel('整理区域').selectOption('vault')
  await page.locator('.vpSpace').getByText('预览整理', { exact: false }).click()
  await checkWidth()
  assert.match(await page.locator('.vpSheet').innerText(), /转移到猎人 · 2 件/)
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1410, height: 928 })
  await click('清单更新')
  await click('每周检查已关闭')
  await page.getByText('每周检查已开启').waitFor()
  await click('立即检查')
  await page.getByText('已核对，当前清单与上游一致。').waitFor()
  await page.setViewportSize({ width: 930, height: 600 })
  await checkWidth()
  assert.deepEqual(await page.evaluate(() => window.operations), [])
  await open('?cached=1')
  assert.equal(await page.locator('.vaultTile[draggable="true"]').count(), 0)
  await page.getByText(/只读快照 · 2026/).waitFor()
  await shot('small')
  await tiles.first().click()
  assert.equal(await page.locator('.vaultActions .btn').count(), 0)
  assert.equal(
    await page.locator('.vaultInspect').evaluate((el) => el.scrollWidth > el.clientWidth + 1),
    false,
  )
  assert.deepEqual(await page.evaluate(() => window.operations), [])
  await verifyGuideHealth(page)
  assert.deepEqual(errors, [])
  console.error('Vault UI passed, 0 account writes, network restricted to test server.')
} finally {
  await browser.close()
  await server.close()
}

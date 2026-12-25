// Exercise the real application shell with public activity definitions only.
// This test has no credentials, account data, or network access outside the local Vite server.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
let browser
try {
  await server.listen()
  const base = 'http://127.0.0.1:' + server.httpServer.address().port
  const { activityLocation, lookupGuides } = await server.ssrLoadModule('/src/semantic.ts')
  const { paths, book } = await server.ssrLoadModule('/src/routeIndex.ts')
  const { empty } = await server.ssrLoadModule('/src/core.ts')
  const db = JSON.parse(gunzipSync(await readFile('public/guardian-defs.json.gz')))
  const activity = (hash) => ({ hash, name: db.activities[hash][0] })
  const current = (hash) => ({
    signed: true,
    follow: true,
    activity: activity(hash),
    activityUpdated: new Date().toISOString(),
  })
  const covered = new Set(),
    missions = new Set(),
    ids = new Set()
  for (const p of paths.filter((p) => !p.old)) {
    for (const hash of p.hashes) {
      const live = activityLocation(current(hash))
      assert.equal(live.path.key, p.key)
      assert(!ids.has(hash))
      ids.add(hash)
      covered.add(p.key)
      if (live.jump != null) {
        assert.equal(p.category, '主线')
        const mission = p.steps[live.jump].mission
        assert(mission && db.activities[hash][0].includes(mission))
        assert.equal(p.steps.filter((s) => s.mission === mission).length, 1)
        missions.add(p.key + '/' + mission)
      }
    }
  }
  console.log(
    'Verified',
    ids.size,
    'activity ids,',
    covered.size,
    'locations,',
    missions.size,
    'unique mission steps',
  )
  const raid = 2192826039,
    quest = 1725925815,
    dungeon = 1077850348,
    ambiguous = 2999697936
  const now = current(raid),
    scope = book['salvations-edge']
  assert.equal(activityLocation(current(quest)).jump, 7)
  assert.equal(activityLocation(current(ambiguous)).jump, undefined)
  for (const change of [
    { activity: { ...now.activity, mintedAt: new Date(Date.now() - 165000).toISOString() } },
    { cached: true },
    { follow: false },
    { activityError: 'offline' },
    { expires: 0 },
    { activity: { hash: 42, name: scope.name, guideId: scope.key } },
    { activityUpdated: new Date(Date.now() - 161000).toISOString() },
  ]) {
    assert(!activityLocation({ ...now, ...change }))
  }
  assert.equal(lookupGuides([], '老四', empty, now, 60, scope).hits[0].item.jump, 3)
  assert.equal(lookupGuides([], '玻璃宝库', empty, now, 60, scope).hits.length, 0)
  assert.equal(
    lookupGuides([], '当前任务', empty, current(quest), 60, book['witch-ritual']).hits[0].item.jump,
    7,
  )
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const page = await browser.newPage({ viewport: { width: 370, height: 600 } })
  page.setDefaultTimeout(7000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', (r) =>
    r
      .request()
      .url()
      .startsWith(base + '/')
      ? r.continue()
      : r.abort(),
  )
  await page.addInitScript((initial) => {
    window.snapshot = initial
    window.calls = []
    window.pywebview = {
      api: {
        rpc: async (action, args) => {
          if (action === 'boot') return { mini: location.search.includes('mini'), data: {}, keyError: '' }
          if (action === 'account') return window.snapshot
          if (action === 'weekly') return []
          if (action === 'market') return { busy: false }
          if (
            action === 'save' ||
            action === 'equipment' ||
            (action === 'assistant' && args.action === 'rank')
          )
            window.calls.push(action)
          return null
        },
      },
    }
  }, now)
  const event = (action, arg) => page.evaluate(([a, v]) => window.orbitEvent(a, v), [action, arg])
  const sync = (s) =>
    page.evaluate((next) => {
      window.snapshot = next
      window.orbitEvent('account')
    }, s)
  const expectRoute = (key) => page.locator('main[data-detail="path-' + key + '"] .path-reader').waitFor()
  await page.goto(base + '/?mini')
  await page
    .getByText(/本关 · 救赎的边缘/)
    .first()
    .waitFor()
  await event('toggle')
  await expectRoute('salvations-edge')
  await page.locator('.path-list').waitFor()
  await sync(current(quest))
  await expectRoute('witch-ritual')
  await page.locator('.path-objective h2', { hasText: '交流' }).waitFor()
  await page.getByText('任务名匹配').waitFor()
  await page.screenshot({ path: 'build/activity-quest.png' })
  await sync(current(ambiguous))
  await expectRoute('new-light')
  await page.locator('.path-list').waitFor()
  await sync({ ...now, activity: null })
  await page.locator('main[data-detail=""] .searchlist').waitFor()
  assert.equal(await page.locator('.activity-scope').count(), 0)
  await sync(current(dungeon))
  await expectRoute('prophecy')
  await sync({ ...now, activityError: 'offline' })
  await page.locator('main[data-detail=""] .searchlist').waitFor()
  await sync(current(raid))
  await expectRoute('salvations-edge')
  await event('search')
  const input = page.locator('.global input')
  await input.fill('老四')
  await page.locator('[data-row="0"]', { hasText: '真理' }).waitFor()
  await page.screenshot({ path: 'build/activity-filter.png' })
  await input.fill('玻璃宝库')
  await page.getByText(/本关没有匹配/).waitFor()
  await page.getByRole('button', { name: '全库', exact: true }).click()
  await page.locator('[data-row="0"]', { hasText: '玻璃拱顶' }).waitFor()
  await sync(current(quest))
  await page
    .getByText(/本关 · 邪姬魅影/)
    .first()
    .waitFor()
  assert.equal(await input.inputValue(), '玻璃宝库')
  await page.locator('.follow-location').click()
  await expectRoute('witch-ritual')
  await page.locator('.path-play').first().click()
  await page.locator('.path-player iframe').waitFor()
  await sync(current(raid))
  await page.locator('.follow-location[title*="救赎的边缘"]').waitFor()
  assert(await page.locator('.path-player iframe').isVisible())
  await page.locator('.follow-location').click()
  await expectRoute('salvations-edge')
  await event('assistant')
  await page.locator('.ga-field input').fill('老四')
  await page.locator('.ga-open').first().filter({ hasText: '真理' }).waitFor()
  assert.deepEqual(await page.evaluate(() => window.calls), [])
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(base)
  await page.locator('.global input').fill('老四')
  await page.locator('[data-row="0"]', { hasText: '真理' }).waitFor()
  await sync(current(dungeon))
  await page.locator('.activity-scope').filter({ hasText: '预言' }).waitFor()
  assert.equal(await page.locator('main').getAttribute('data-detail'), '')
  assert.deepEqual(await page.evaluate(() => window.calls), [])
  assert.deepEqual(errors, [])
  console.log(
    'Desktop and overlay OK: activity transitions, orbit, offline, scope, text, player, manual resume and assistant',
  )
} finally {
  await browser?.close()
  await server.close()
}

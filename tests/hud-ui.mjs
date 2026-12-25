import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'

const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
await server.listen()
let browser
try {
  const { book } = await server.ssrLoadModule('/src/routeIndex.ts')
  const { empty } = await server.ssrLoadModule('/src/core.ts')
  const { panelFeed } = await server.ssrLoadModule('/src/HudFeed.ts')
  const { activityLocation } = await server.ssrLoadModule('/src/semantic.ts')
  const live = activityLocation({
    signed: true,
    follow: true,
    activityUpdated: new Date().toISOString(),
    activity: { hash: 2192826039, name: '救赎的边缘' },
  })
  assert.equal(panelFeed(empty, live).index, -1)
  assert.equal(panelFeed(empty, undefined).route, undefined)
  const content = panelFeed(empty, live, { key: 'salvations-edge', step: 3 })
  assert.equal(content.key, 'salvations-edge')
  assert.equal(content.route, book['salvations-edge'].name)
  assert.match(content.body, /真理/)
  assert.equal(content.source, '手动固定')
  const base = 'http://127.0.0.1:' + server.httpServer.address().port
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const page = await browser.newPage()
  page.setDefaultTimeout(4000)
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
  await page.addInitScript(() => {
    window.calls = []
    window.pywebview = {
      api: {
        rpc: async (k, n) => {
          window.calls.push([k, n])
        },
      },
    }
  })
  await page.goto(base + '/hud.html')
  await page.waitForFunction(() => !!window.orbitEvent)
  for (const scale of [75, 100, 145]) {
    for (const editing of [false, true]) {
      for (const kind of ['step', 'route']) {
        const box = { scale, alpha: 90, enabled: true }
        const width = Math.round((366 * scale) / 100),
          height = Math.round(((kind === 'step' ? 172 : 117) * scale) / 100) + (editing ? 40 : 0)
        await page.setViewportSize({ width, height })
        await page.evaluate((obj) => window.orbitEvent('widgets', obj), {
          content,
          kind,
          box,
          editing,
          keys: empty.keys,
        })
        await page.locator('.hudFrame.' + kind + (editing ? '.editing' : ':not(.editing)')).waitFor()
        if (scale === 100)
          await page.screenshot({ path: 'build/hud-' + kind + (editing ? '-edit' : '') + '.png' })
        const measure = await page.evaluate(() =>
          [...document.querySelectorAll('.hudFrame,.design,article')].map((el) => [
            el.scrollWidth - el.clientWidth,
            el.scrollHeight - el.clientHeight,
          ]),
        )
        assert.ok(
          measure.every((d) => d[0] <= 1 && d[1] <= 1),
          JSON.stringify({ measure, kind, editing, scale }),
        )
        if (editing && kind === 'route') await page.locator('.segments button').first().click()
      }
    }
  }
  const long = Object.values(book).find((path) => path.steps.length >= 20)
  const longContent = panelFeed(empty, undefined, { key: long.key, step: 0 })
  await page.evaluate((obj) => window.orbitEvent('widgets', obj), {
    content: longContent,
    kind: 'route',
    box: { scale: 100, enabled: true, alpha: 90 },
    editing: true,
    keys: empty.keys,
  })
  await page.locator('[title=后九步]').click()
  await page.locator('.segments button:not(.page)').first().click()
  assert.deepEqual(await page.evaluate(() => window.calls.at(-1)), ['step', 9])
  assert.deepEqual(errors, [])
  assert.equal(await page.evaluate(() => window.calls.filter((v) => v[0] === 'step' && v[1] === 0).length), 3)
  console.log('HUD widget layout, selection, active and manual modes passed at 75 / 100 / 145 %')
} finally {
  await browser?.close()
  await server.close()
}

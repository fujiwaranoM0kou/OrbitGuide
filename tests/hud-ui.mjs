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
  assert.ok(content.links.some((v) => v.url.endsWith('/salvations-edge#enc-verity')))
  assert.ok(content.links.some((v) => v.url.endsWith('/tools/verity')))
  assert.ok(content.links[0].caption.startsWith('中文'))
  const current = Object.values(book).filter((p) => !p.old && ['地牢', '突袭'].includes(p.category))
  let checked = 0
  const mapKeys = new Set()
  for (const path of current)
    for (const [step] of path.steps.entries()) {
      const body = panelFeed(empty, undefined, { key: path.key, step })
      const chapter = body.links.find(
        (l) => l.url.includes('atlas.ryndi.dev/activity/') && l.url.includes('#enc-'),
      )
      assert.ok(chapter, path.key + ' ' + step)
      assert.ok(!mapKeys.has(chapter.url))
      mapKeys.add(chapter.url)
      if (chapter.kind === 'map') checked++
    }
  assert.ok(mapKeys.size >= 78 && checked >= 60)
  console.log('Verified', mapKeys.size, 'distinct Endgame Atlas encounter anchors,', checked, 'with maps.')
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
      for (const kind of ['step', 'route', 'tactic', 'diagram']) {
        const box = { scale, alpha: 90, enabled: true }
        const width = Math.round((366 * scale) / 100),
          height =
            Math.round(({ step: 172, route: 117, diagram: 284, tactic: 142 }[kind] * scale) / 100) +
            (editing ? 40 : 0)
        await page.setViewportSize({ width, height })
        await page.evaluate((obj) => window.orbitEvent('widgets', obj), {
          content: { ...content, canMark: true },
          duty: '分工'.repeat(30),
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
        if (editing && kind === 'tactic') {
          const quick = page.locator('.quickLink').first()
          await quick.click()
          assert.deepEqual(await page.evaluate(() => window.calls.at(-1)), [
            'source',
            { url: content.links[0].url, point: content.point },
          ])
          if (content.links.length > 3) {
            await page.getByTitle('切换资料').click()
            assert.equal(await page.locator('.quickLink').count(), content.links.length - 3)
          }
          await page.getByTitle('此组件恢复自动排列').click()
          assert.equal(await page.evaluate(() => window.calls.at(-1)[0]), 'align')
        }
        if (editing && kind === 'route') {
          await page.locator('.markStep').click()
          assert.deepEqual(await page.evaluate(() => window.calls.at(-1)), ['mark', { point: content.point }])
          await page.locator('.segments button').first().click()
        }
        if (!editing) assert.equal(await page.locator('button:enabled').count(), 0)
      }
    }
  }
  const long = Object.values(book).find((path) => path.steps.length >= 20)
  const longContent = panelFeed(empty, undefined, { key: long.key, step: 0 })
  await page.setViewportSize({ width: 366, height: 157 })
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
  await page.evaluate(async () => {
    await import('/tests/hud-hook.tsx')
  })
  await page.waitForFunction(() => !!window.control)
  const expectCard = async (source, index, undo) => {
    await page.waitForFunction(
      ([source, index, undo]) => {
        const c = window.calls.at(-1)?.[1]?.content
        return c && c.source === source && c.index === index && c.canUndo === undo
      },
      [source, index, undo],
    )
  }
  const control = (op) => page.evaluate((op) => window.control({ op }), op)
  const match = (run, jump) => page.evaluate(([run, jump]) => window.matchHud(run, jump), [run, jump])
  await control('widgets')
  await expectCard('任务目标匹配', 1, false)
  await control('hold')
  await expectCard('手动固定', 1, true)
  await control('undo')
  await expectCard('任务目标匹配', 1, false)
  await match('A/1', 2)
  await expectCard('任务目标匹配', 2, true)
  await control('undo')
  await expectCard('手动固定', 1, false)
  await match('A/1', 3)
  await control('follow')
  await expectCard('任务目标匹配', 3, false)
  await match('A/1', -1)
  await expectCard('任务待确认', 3, false)
  assert.deepEqual(await page.evaluate(() => window.calls.at(-1)[1].content.candidates), [1, 3])
  await match('B/1', -1)
  await expectCard('任务待确认', -1, false)
  await control('hold')
  await expectCard('暂停跟随', -1, true)
  await control('undo')
  await expectCard('任务待确认', -1, false)
  await match('B/2', 4)
  await expectCard('任务目标匹配', 4, false)
  await match('', -1)
  await expectCard('未固定关卡', undefined, false)
  assert.deepEqual(await page.evaluate(() => window.writes), [])
  assert.deepEqual(errors, [])
  console.log('HUD widget layout, selection, active and manual modes passed at 75 / 100 / 145 %')
} finally {
  await browser?.close()
  await server.close()
}

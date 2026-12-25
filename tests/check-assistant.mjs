// node tests/check-assistant.mjs — real local JSON, no game, billing, or desktop window.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'

const server = await createServer({
  configFile: false,
  cacheDir: 'node_modules/.vite-assistant-test',
  server: { host: '127.0.0.1', port: 0, hmr: false },
  optimizeDeps: {
    noDiscovery: true,
    include: [
      'react',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      'react-dom/client',
      'lucide-react',
      'pinyin-pro',
    ],
  },
  plugins: [
    {
      name: 'isolated-assistant-test',
      configureServer(host) {
        host.middlewares.use((req, res, next) => {
          if (!req.url.startsWith('/assistant-test.html')) return next()
          res.setHeader('content-type', 'text/html;charset=utf-8')
          res.end(
            '<!doctype html><html lang="zh-CN"><body style="margin:0"><div id="root"></div><script type="module" src="/tests/assistant-fixture.tsx"></script></body></html>',
          )
        })
      },
    },
  ],
})

async function searchTests() {
  const api = await server.ssrLoadModule('/src/semantic.ts')
  const { empty } = await server.ssrLoadModule('/src/core.ts')
  const { book } = await server.ssrLoadModule('/src/routeIndex.ts')
  const read = async (name) => JSON.parse(await readFile('src/data/' + name + '.json', 'utf8'))
  const guides = [...(await read('videos')), ...(await read('articles')), ...(await read('routes')).extra]
  const lookup = (q, s) => api.lookupGuides(guides, q, empty, s)
  const top = (q, s) => api.semanticSearch(guides, q, empty, s, 1)[0]
  const cases = [
    ['VOG old', 'vault-of-glass'],
    ['VOG 神谕', 'vault-of-glass', 1],
    ['VOG老2', 'vault-of-glass', 1],
    ['VOG second encounter', 'vault-of-glass', 1],
    ['玻璃宝库尾王', 'vault-of-glass', 4],
    ['Atheon final boss', 'vault-of-glass', 4],
    ['救赎边缘老四怎么打', 'salvations-edge', 3],
    ['老四 · 真理', 'salvations-edge', 3],
    ['Salvation’s Edge encounter 4', 'salvations-edge', 3],
    ['深石地窖 老二', 'deep-stone-crypt', 1],
    ['邪姬魅影 主线 第3步', 'witch-ritual', 7],
    ['邪姬魅影 前置 第3步', 'witch-ritual', 4],
    ['The Witch Queen step 18', 'witch-ritual', 22],
    ['花园神性解谜', 'divinity'],
    ['VOG secret chest', 'pearls'],
    ['救赎边缘红框开关', 'edge-box'],
  ]
  for (const [q, route, jump] of cases) {
    const hit = top(q)
    assert.equal(hit?.route, route, q)
    assert.equal(hit?.jump, jump, q)
  }
  const works = [
    ['void hunter PvP build', /猎人做pvp/],
    ['虚猎 pvp 图文', /猎人做pvp/],
    ['萌新想用绿术', /缚丝术士/],
    ['新手不会操作，冰泰怎么配才能保命', /不死冰泰坦/],
    ['火猎回血', /治愈/],
    ['刚回坑怎么提光', /回坑须知/],
    ['狼头催化哪里拿', /加拉尔号角/],
    ['Gjallarhorn catalyst', /加拉尔号角/],
    ['宗师日落勇士', /宗师/],
    ['武器该不该留', /留不该留/],
    ['术士宗师怎么配不容易死', /不容易死/],
    ['xklr', /虚空/],
  ]
  for (const [q, title] of works) assert.match(top(q)?.title || '', title, q)
  assert.match(lookup('宿命边缘 微积分').hits[0]?.part?.title || '', /微积分/)
  for (const q of ['', '树莓蛋糕配方', '死亡搁浅', '为什么地球会转'])
    assert.equal(lookup(q).hits.length, 0, q)
  assert.ok(lookup('邪姬魅影 第999步').notice)
  assert.ok(lookup('军火交易商').notice)
  assert.ok(lookup('破碎王座 T5 掉落').notice)
  assert.ok(lookup('不依赖神器的棱镜术士').notice)
  assert.ok(top('VOG 不要图文').video)
  assert.ok(!top('VOG 不想看视频').video)
  assert.deepEqual(lookup('当前副本怎么打').hits, [])
  const linked = lookup('救赎边缘老4').hits.find((h) => h.part)
  assert.equal(linked.item.id, 'bv-BV1pZ421M7ps')
  assert.equal(linked.part.url, linked.item.video + '?p=7')
  const p = book['salvations-edge']
  const live = {
    follow: true,
    signed: true,
    activityUpdated: new Date().toISOString(),
    activity: { hash: p.hashes[0], name: p.name },
  }
  const recent = { ...empty, progress: { 'path-salvations-edge': 3 } }
  const rec = (config = {}, limit = 4) => api.recommendGuides(guides, { ...live, ...config }, recent, limit)
  assert.equal(rec()[0].jump, 3)
  assert.equal(rec()[1].id, linked.item.id)
  assert.ok(rec().find((t) => t.route === 'verity'))
  assert.equal(top('老四怎么打', live).jump, 3)
  assert.equal(top('VOG尾王', live).route, 'vault-of-glass')
  assert.equal(top('火猎回血', live).category, '猎人')
  assert.equal(rec({ activity: { hash: 1, guideId: 'gambit' } })[0].topic, 'gambit')
  assert.equal(top('当前活动', { ...live, activity: { hash: 1, guideId: 'gambit' } }).topic, 'gambit')
  for (const changed of [
    { signed: false },
    { cached: true },
    { follow: false },
    { activityError: 'offline' },
    { activity: { hash: 0, guideId: p.key } },
    { activityUpdated: new Date(Date.now() - 161000).toISOString() },
    { activityUpdated: 'bad timestamp' },
    { activityUpdated: new Date(Date.now() + 90000).toISOString() },
    { activity: { hash: 42, name: p.name } },
  ])
    assert.deepEqual(rec(changed), [], JSON.stringify(changed))
  const pointer = { quote: '索引测试', url: 'https://example.org/', part: 7 }
  const extra = {
    ...guides[0],
    id: 'test',
    title: '救赎边缘老四',
    topic: undefined,
    managed: true,
    assignments: [p.key],
    pointers: { [p.key + '/' + p.steps[3].id]: pointer },
  }
  const scoped = api.lookupGuides([...guides, extra], '老四怎么打', recent, live)
  assert.equal(scoped.hits.find((h) => h.item.id === 'test').part.url, pointer.url)
  console.log(
    'Assistant search OK:',
    guides.length,
    'sources,',
    cases.length,
    'route cases,',
    works.length,
    'intent cases, freshness, pointers, unknowns',
  )
}

async function uiTests() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  try {
    const base = 'http://127.0.0.1:' + server.httpServer.address().port
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })
    await page.route('**/*', (route) =>
      route
        .request()
        .url()
        .startsWith(base + '/')
        ? route.continue()
        : route.abort(),
    )
    page.setDefaultTimeout(6500)
    const first = page.locator('.ga-result .ga-source strong').first()
    const input = page.getByLabel('搜索原作和副本步骤')
    const checkWidth = async () =>
      assert.equal(
        await page.evaluate(
          () => document.querySelector('main').scrollWidth > document.querySelector('main').clientWidth,
        ),
        false,
      )
    for (const width of [1280, 416, 320]) {
      await page.setViewportSize({ width, height: width > 600 ? 800 : 580 })
      await page.goto(base + '/assistant-test.html' + (width < 600 ? '?mini' : ''))
      await input.waitFor()
      await checkWidth()
      await input.fill('救赎边缘老四怎么打')
      await page.locator('.ga-part').first().waitFor()
      assert.match(await first.innerText(), /真理/)
      await checkWidth()
      if (process.env.ORBIT_ASSISTANT_SHOTS)
        await page.screenshot({ path: process.env.ORBIT_ASSISTANT_SHOTS + '/assistant-' + width + '.png' })
      await input.press('ArrowDown')
      await input.press('ArrowDown')
      assert.match(await page.locator('.ga-active strong').innerText(), /老四/)
      await input.press('ArrowUp')
      await input.press('Enter')
      assert.equal(await page.evaluate(() => window.opened.jump), 3)
      await page.locator('.ga-filters button').filter({ hasText: '图文' }).click()
      assert.equal(await page.locator('.ga-kind').first().innerText(), '图文')
      await input.fill('为什么地球会转')
      await page.locator('.ga-empty').waitFor()
      await input.press('Escape')
      assert.equal(await input.inputValue(), '')
      await input.fill('救赎边缘老四 secret-123')
      assert.equal(await page.evaluate(() => window.requests.length), 0)
      await page.locator('.ga-ai summary').click()
      await page.getByText('付费重排一次').click()
      await page.locator('.ga-proof').waitFor()
      const payloads = await page.evaluate(() => window.requests)
      assert.equal(payloads.length, 1)
      assert.ok(!JSON.stringify(payloads).includes('secret-123'))
      assert.ok(payloads[0].confirm)
      await page.getByText('恢复本机排序').click()
      assert.equal(await page.locator('.ga-proof').count(), 0)
      await checkWidth()
    }
    await page.goto(base + '/assistant-test.html?live')
    await page.getByText(/本机上次阅读/).waitFor()
    await page.getByText('第4关', { exact: true }).click()
    assert.match(await first.innerText(), /真理/)
    await page.getByText(/本机上次阅读/).waitFor({ state: 'hidden' })
    await page.getByText(/等待新的活动信息/).waitFor()
    assert.equal(await page.evaluate(() => window.requests.length), 0)
    assert.deepEqual(errors, [])
    console.log('Assistant UI OK: 1280/416/320, keyboard, source filters, paid-action isolation, live expiry')
  } finally {
    await browser.close()
  }
}
try {
  await server.listen()
  await searchTests()
  await uiTests()
} finally {
  await server.close()
}

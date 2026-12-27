import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { readFile } from 'node:fs/promises'
const vite = await createServer({
  configFile: false,
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  logLevel: 'error',
})
try {
  const { planDay, personalLookup, dayKey, allowed } = await vite.ssrLoadModule('/src/agendaLogic.ts')
  const { empty } = await vite.ssrLoadModule('/src/core.ts')
  const atlas = JSON.parse(await readFile('src/data/atlas.json', 'utf8'))
  const ctx = { data: empty, state: {}, atlas, guides: [], shops: [] }
  const first = planDay(ctx)[0]
  assert.equal(first.item.route, 'new-light')
  const now = Date.now()
  const saved = { ...ctx, data: { ...empty, agenda: { day: dayKey(now), done: [first.id] } } }
  assert.equal(planDay(saved, now)[0].done, true)
  assert.equal(planDay(saved, now + 86400000)[0].done, false)
  assert.equal(allowed('final-shape', { ownedOnly: true }, 1024), true)
  assert.equal(allowed('final-shape', { ownedOnly: true }, 32), false)
  assert.equal(allowed('final-shape', { ownedOnly: true, access: { 'final-shape': true } }, 32), true)
  assert.equal(allowed('red-war', {}), false)
  assert.match(personalLookup('我的仓库有哪些T5', ctx).note, /连接/)
  assert.ok(personalLookup('今天做什么', ctx).rows[0].item)
  assert.equal(personalLookup('无限火力', ctx), undefined)
  assert.equal(personalLookup('命运终结者在哪里刷', ctx).rows[0].item.route, 'vault-of-glass')
  assert.equal(personalLookup('命运终结者在哪里刷', ctx).rows[0].item.jump, 2)
  const owned = {
    id: '',
    name: '烈日弹丸',
    category: '武器',
    hash: 2907129557,
    atlasId: 'a-2907129557',
    perks: [],
    type: '手炮',
    tier: '异域',
    location: '仓库',
    gearTier: 5,
    instanceId: 'test-only',
  }
  const state = {
    profile: {
      items: [owned],
      milestones: [
        { hash: 123, endsAt: new Date(now - 100).toISOString() },
        { name: 'soon', hash: 345, endsAt: new Date(now + 123456).toISOString() },
      ],
      characters: [],
    },
  }
  const ctx2 = { ...ctx, state }
  assert.equal(personalLookup('我的仓库有哪些T5', ctx2).rows.length, 1)
  assert.equal(personalLookup('我有哪些T4', ctx2).rows.length, 0)
  assert.equal(personalLookup('我有哪些异域手炮', ctx2).rows[0]?.title, '烈日弹丸')
  assert.deepEqual(
    personalLookup('什么快过期', ctx2, now).rows.map((r) => r.title),
    ['soon'],
  )
  const duo = {
    ...ctx2,
    state: {
      profile: {
        ...state.profile,
        items: [owned, { ...owned, category: '装备', name: '护甲', type: '头盔' }],
      },
    },
  }
  assert.equal(personalLookup('我有几把武器', duo).rows.length, 1)
  assert.equal(personalLookup('我有哪些护甲', duo).rows.length, 1)
  assert.match(personalLookup('我的配装还差什么', duo).note, /没有保存/)
  const stock = { name: '烈日弹丸', atlasId: 'a-2907129557', hash: 2907129557 }
  const shops = [{ name: 'shop', id: 'abc', expiresAt: new Date(now + 123456).toISOString(), items: [stock] }]
  const match = planDay({ ...ctx, shops, data: { ...empty, favs: ['a-2907129557'] } }, now).find(
    (t) => t.area === '商店',
  )
  assert.equal(match.item.title, stock.name)
  assert.ok(
    !planDay({ ...ctx, shops, data: { ...empty, favs: ['a-2907129557'] } }, now + 223456).some(
      (t) => t.area === '商店',
    ),
  )
  console.log(
    'Agenda dates, expansion filters, equipment goals, acquisition links, account-only questions, vendor expiry OK.',
  )
} finally {
  await vite.close()
}

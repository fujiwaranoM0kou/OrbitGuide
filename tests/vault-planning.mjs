import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({
  server: { middlewareMode: true, hmr: false, watch: null },
  appType: 'custom',
  logLevel: 'error',
})
try {
  const { optimizeArmor, armorStats } = await server.ssrLoadModule('/src/vaultArmor.ts')
  const { organize, planBatch, matchesCombo, perkTerm } = await server.ssrLoadModule('/src/vaultPlanning.ts')
  const { armor } = await server.ssrLoadModule('/src/ownedPlan.ts')
  const { availableBuilds, inventoryIndex } = await server.ssrLoadModule('/src/guardianRules.ts')
  const atlas = [
    { id: 'helm', title: '星界夜鹰', category: '装备', tags: ['异域', '猎人'], aliases: ['金枪头'] },
    { id: 'gun', title: '烈日弹丸', category: '武器', tags: ['异域', '烈日'], aliases: ['小太阳'] },
  ]
  const inventory = inventoryIndex(
    [
      {
        atlasId: 'helm',
        category: '装备',
        name: '星界夜鹰',
        role: '猎人',
        location: '仓库',
        tier: '异域',
        tags: ['异域'],
        perks: [],
        stats: {},
      },
    ],
    atlas,
  )
  const guides = ['小太阳和金枪头', '金枪头', '烈日猎人'].map((title) => ({
    title,
    tags: ['烈日'],
    kind: 'build',
    category: '猎人',
  }))
  const builds = availableBuilds(guides, inventory, '猎人', 'hunter', atlas)
  assert.equal(builds.filter((g) => g.namedMatch).length, 1)
  assert.equal(builds[0].guide.title, '金枪头')
  assert.deepEqual(builds[1].missing, ['烈日弹丸'])
  const rows = armor.flatMap((slot, n) => [
    {
      name: 'armor' + n,
      instanceId: 'a' + n,
      slot,
      tier: '传说',
      role: '猎人',
      location: '仓库',
      quantity: 1,
      category: '装备',
      stats: { 手雷: 20, 武器: 10 },
      transferStatus: 0,
      slotCapacity: 10,
    },
    {
      name: 'exotic' + n,
      instanceId: 'e' + n,
      slot,
      tier: '异域',
      role: '猎人',
      location: '仓库',
      quantity: 1,
      category: '装备',
      stats: { 手雷: 30, 武器: 30 },
      transferStatus: 0,
      slotCapacity: 10,
    },
  ])
  for (const i of rows) i.tags = []
  const p = {
    characters: [
      { id: 'hunter', role: '猎人' },
      { id: 'warlock', role: '术士' },
    ],
    characterId: 'hunter',
    items: rows,
    vaultUsed: 10,
    vaultCapacity: 10,
  }
  const goals = { 手雷: 120, 武器: 90 }
  const best = optimizeArmor(p, goals, 'e1')
  assert.equal(best.items.length, 5)
  assert.equal(best.items[1], rows[3])
  assert.equal(best.totals[armorStats.indexOf('武器')], 70)
  assert.equal(best.totals[armorStats.indexOf('手雷')], 110)
  assert.equal(best.trimmed, false)
  assert.equal(optimizeArmor({ ...p, characterId: 'warlock' }, goals).missing.length, 5)
  assert.equal(optimizeArmor({ ...p, items: rows.slice(2) }, goals).items.length, 0)
  const alternative = { ...rows[4], instanceId: 'alternate', stats: { 武器: 35, 手雷: 1 } }
  const changed = optimizeArmor({ ...p, items: [...rows, alternative] }, { 手雷: 90, 武器: 95 })
  assert.ok(changed.items.includes(alternative))
  assert.ok(changed.items.filter((i) => i.tier === '异域').length <= 1)
  const terms = (text) => text.split(' ').map(perkTerm)
  const i = {
    perks: ['甲', '甲乙'],
    socketColumns: [
      {
        slot: 1,
        plugs: [
          { name: '甲', kind: '特性', active: true },
          { name: '丙', kind: '强化特性', active: false },
        ],
      },
      { slot: 3, plugs: [{ name: '甲乙', kind: '特性', active: true }] },
    ],
  }
  assert.equal(matchesCombo(i, terms('perk:甲 enhanced:丙')), true)
  assert.equal(matchesCombo(i, terms('perk:甲乙 available:甲')), false)
  assert.equal(matchesCombo(i, terms('perk:甲乙 active:丙')), false)
  assert.equal(matchesCombo(i, terms('perk:甲乙 available:丁|丙')), true)
  assert.equal(matchesCombo(i, terms('perk:甲乙 perk:甲 enhanced:丙')), false)
  assert.equal(matchesCombo(i, terms('perk:甲乙 perk:甲乙')), false)
  assert.equal(matchesCombo({ ...i, socketColumns: undefined }, terms('active:甲乙 active:甲')), true)
  const source = { ...rows[0], instanceId: 'b', location: '背包', characterId: 'hunter' }
  const limited = { ...p, items: [...rows, source] }
  let plan = planBatch(limited, [source, rows[0]], 'move', 'warlock')
  assert.equal(plan.requests, 3)
  assert.deepEqual(plan.ready, [rows[0], source])
  assert.equal(plan.available, 1)
  assert.equal(planBatch(limited, [source], 'move', 'vault').ready.length, 0)
  assert.equal(planBatch(limited, [source, source], 'lock').ready.length, 0)
  assert.equal(
    planBatch(
      limited,
      [
        { ...source, locked: false, lockable: true },
        { ...source, locked: false, lockable: true },
      ],
      'lock',
    ).ready.length,
    1,
  )
  const space = organize(p, 'vault', 'hunter', 3, (i) => (i === rows[0] ? 'star' : ''))
  assert.equal(space.chosen.length, 3)
  assert.ok(space.chosen.every((i) => i !== rows[0] && i.tier !== '异域'))
  const pack = Array.from({ length: 9 }, (_, i) => ({ ...source, instanceId: 's' + i }))
  const second = { ...pack[0], instanceId: 's9', slot: armor[1], light: 1 }
  const spare = organize(
    { ...p, items: [...rows, ...pack, second], vaultCapacity: 11 },
    'hunter',
    'vault',
    2,
    () => '',
  )
  assert.equal(spare.needed, 1)
  assert.equal(spare.chosen[0], pack[0])
  const large = Array.from({ length: 280 }, (_, n) => ({
    ...rows[n % 10],
    instanceId: 't' + n,
    slot: armor[n % 5],
    tier: n % 11 === 0 ? '异域' : '传说',
    stats: Object.fromEntries(armorStats.map((key, k) => [key, (n * 29 + k * 7 + n * k * 3) % 31])),
  }))
  const started = performance.now()
  const measured = optimizeArmor({ ...p, items: large }, Object.fromEntries(armorStats.map((k) => [k, 100])))
  assert.equal(measured.items.length, 5)
  // The old 1200-signature cap could not prove this solution. The second pass
  // finds the upper bound even though 56^5 complete combinations exist.
  assert.equal(measured.trimmed, false)
  assert.ok(measured.totals.every((v) => v >= 100))
  assert.equal(
    measured.totals.reduce((a, b) => a + b),
    armor.reduce(
      (sum, slot) =>
        sum +
        Math.max(
          ...large.filter((i) => i.slot === slot).map((i) => Object.values(i.stats).reduce((a, b) => a + b)),
        ),
      0,
    ),
  )
  const hard = large.map((i, n) => ({
    ...i,
    stats: Object.fromEntries(
      armorStats.map((key, j) => [key, (n * 29 + j * 13 + ((n * n * (j + 1)) % 47)) % 29]),
    ),
  }))
  assert.equal(
    optimizeArmor({ ...p, items: hard }, Object.fromEntries(armorStats.map((k) => [k, 200]))).trimmed,
    true,
  )
  const { goalMatches, captureItem, planSet } = await server.ssrLoadModule('/src/vaultProjectsLogic.ts')
  const weapon = {
    ...rows[0],
    category: '武器',
    hash: 100,
    slot: '动能武器',
    socketColumns: [
      {
        slot: 1,
        plugs: [
          { hash: 81, base: 1 },
          { hash: 2, base: 2 },
        ],
      },
    ],
  }
  const goal = { hash: 100, perks: [{ hash: 1 }, { hash: 2 }] }
  assert.equal(goalMatches(goal, weapon), false)
  weapon.socketColumns.push({ slot: 3, plugs: [{ hash: 1, base: 1 }] })
  assert.equal(goalMatches(goal, weapon), true)
  assert.equal(goalMatches(goal, { ...weapon, hash: 101 }), false)
  assert.equal(goalMatches(goal, { ...weapon, location: '邮政' }), false)
  const snap = captureItem({ ...weapon, loadoutSockets: [{ slot: 1, hash: 2, name: 'B' }] })
  const live = {
    ...p,
    items: [
      { ...weapon, loadoutSockets: [{ slot: 1, hash: 81, name: 'A', available: [{ hash: 2, name: 'B' }] }] },
    ],
  }
  assert.equal(planSet(live, [snap], false).requests, 2)
  assert.equal(planSet(live, [snap], true).requests, 3)
  assert.equal(planSet(live, [snap, snap], true).issues.length, 1)
  assert.equal(planSet(live, [{ ...snap, hash: 999 }], true).issues.length, 1)
  console.log(
    'Armor, discrete perk matching, batch preflight and space planning OK. 280-item search',
    Math.round(performance.now() - started),
    'ms',
  )
} finally {
  await server.close()
}

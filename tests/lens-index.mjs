import assert from 'node:assert/strict'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: false,
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  logLevel: 'error',
})
try {
  const { lensTargets, indexedPaths, searchTargets, describeMatch, cleanReading } =
    await vite.ssrLoadModule('/src/lensIndex.ts')
  const { paths } = await vite.ssrLoadModule('/src/routeIndex.ts')
  const story = paths
    .filter((p) => !p.old && p.category === '主线')
    .flatMap((p) => p.steps.map((step, index) => ({ path: p.key, step, index })))
  assert.equal(story.length, 257)
  for (const lang of ['原文', 'zh-chs', 'en']) {
    let first = 0
    const misses = []
    for (const { path, step, index } of story) {
      const target = lensTargets.find((t) => t.path === path && t.step === step.id)
      const query =
        lang === '原文' ? step.text : target?.aliases.find((a) => a.kind === 'quest' && a.lang === lang)?.text
      assert.ok(query, `${path}/${step.id} missing ${lang}`)
      const hits = searchTargets(query)
      const rank = hits.findIndex((h) => h.path.key === path && h.step.id === step.id && h.index === index)
      if (rank === 0) first++
      if (rank < 0 || hits[rank].manual || hits[rank].score !== hits[0].score)
        misses.push([path, step.id, query])
    }
    console.log(
      `${lang} 主线最高分召回（含并列） ${story.length - misses.length}/${story.length}，首位 ${first}/${story.length}`,
    )
    assert.deepEqual(misses, [])
  }

  const exact = (hits) => hits.filter((h) => h.score === hits[0].score)
  const ikora = ['q1826993016', 'q2881823111', 'q239128441', 'q239128446', 'q239128447', 'q737156186']
  for (const query of ['与火星上飞地内的艾可拉交谈。', 'Speak with Ikora in the Enclave on Mars.']) {
    const hits = searchTargets(query)
    assert.deepEqual(
      exact(hits)
        .map((h) => h.step.id)
        .sort(),
      [...ikora].sort(),
    )
    assert.ok(exact(hits).every((h) => h.path.key === 'witch-ritual' && h.conflicts === 5))
    assert.match(describeMatch(hits), /多个步骤/)
  }
  for (const query of ['与韩潇交谈', 'Speak with Shaw Han']) {
    const hits = searchTargets(query)
    assert.deepEqual(new Set(exact(hits).map((h) => h.path.key)), new Set(['new-light', 'beyond-light']))
    assert.match(describeMatch(hits), /多个步骤/)
    assert.deepEqual(
      searchTargets(query, 'beyond-light').map((h) => h.step.id),
      ['q2577006689'],
    )
  }
  const manual = lensTargets.filter((t) => t.status === 'manual')
  assert.equal(manual.length, 78)
  for (const t of manual) {
    const chapter =
      t.aliases.find((a) => a.location === 'chapter' && a.lang === 'zh-chs') ??
      t.aliases.find((a) => a.location === 'chapter' && a.lang === 'en')
    const hits = searchTargets(chapter.text)
    assert.ok(
      exact(hits).some((h) => h.path.key === t.path && h.step.id === t.step && h.manual),
      t.step,
    )
    assert.match(describeMatch(hits), /手选/)
  }
  assert.ok(indexedPaths.every((p) => !p.old))
  for (const p of paths.filter((p) => p.old)) {
    for (const step of p.steps) assert.ok(searchTargets(step.text).every((h) => !h.path.old))
  }
  assert.equal(cleanReading('x'.repeat(100000)).length, 1800)
  assert.equal(searchTargets('与班西—４４交谈')[0].step.id, 'q2721036673')
  assert.equal(searchTargets('Find Drifter before he leaves orbit.')[0].step.id, 'q79128439')
  for (const query of [
    '我要去超市买香蕉',
    'My coffee is getting cold',
    '再见圣城',
    '123456',
    '当前目标',
    'Objective',
    'x'.repeat(1800) + '与韩潇交谈',
    'abc\n'.repeat(24) + '与韩潇交谈',
    '与班西-45交谈',
    'Speak with Banshee-54',
    'Find Drifter after he leaves orbit.',
    'Complete the "No Time Right" mission.',
    '不要与韩潇交谈',
    'Never speak with Shaw Han',
    'Do not speak with Shaw Han',
  ]) {
    assert.deepEqual(
      searchTargets(query).map((h) => h.step.id),
      [],
      query.slice(0, 80),
    )
  }
  console.log('Lens bilingual matching, duplicates, route scopes, 78 manual chapters and rejected inputs OK.')
} finally {
  await vite.close()
}

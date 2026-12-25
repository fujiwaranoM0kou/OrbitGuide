// Exercise the same index used by the search field, Alt+Q and the scoped assistant.
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({
  configFile: false,
  server: { host: '127.0.0.1', port: 0, hmr: false },
  optimizeDeps: { noDiscovery: true },
  logLevel: 'error',
})
try {
  await server.listen()
  const { book, pathsAsItems, resultsFor } = await server.ssrLoadModule('/src/routeIndex.ts')
  const { empty } = await server.ssrLoadModule('/src/core.ts')
  const { lookupGuides } = await server.ssrLoadModule('/src/semantic.ts')
  const check = (item, key, position) => assert.deepEqual([item?.route, item?.jump], [key, position])
  const query = '微波房'
  const p = book['seraph-shield']
  for (const [q, key, i] of [
    [p.name + query, p.key, 2],
    [query, p.key, 2],
    ['预言老二', 'prophecy', 1],
    ['破碎王座老一', 'shattered-throne', 0],
  ]) {
    check(resultsFor(q, pathsAsItems, [])[0], key, i)
    check(lookupGuides([], q, empty).hits[0]?.item, key, i)
  }
  check(lookupGuides([], query, empty, undefined, 8, p).hits[0]?.item, p.key, 2)
  console.log('Guide coverage OK: Chinese chapters, scoped queries and encounter order.')
} finally {
  await server.close()
}

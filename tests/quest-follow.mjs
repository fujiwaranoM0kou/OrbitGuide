// Offline regression tests with bundled public definitions and synthetic live responses.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { createServer } from "vite";

const server = await createServer({
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
  logLevel: "error",
});
try {
  const { activityLocation, routeEvidence } =
    await server.ssrLoadModule("/src/semantic.ts");
  const { paths } = await server.ssrLoadModule("/src/routeIndex.ts");
  const { panelFeed } = await server.ssrLoadModule("/src/HudFeed.ts");
  const { empty } = await server.ssrLoadModule("/src/core.ts");
  const db = JSON.parse(
    gunzipSync(await readFile("public/guardian-defs.json.gz")),
  );
  const data = { ...empty, autoRoute: true };
  const stamp = (seconds = 0) =>
    new Date(Date.now() + seconds * 1000).toISOString();
  const signal = (itemHash, source = "ItemObjectives") => ({
    itemHash,
    source,
    tracked: true,
    objectives: [{ objectiveHash: 42, progress: 1, completionValue: 2 }],
  });
  const session = (hash, questEvidence, overrides = {}) => ({
    signed: true,
    follow: true,
    activity: {
      hash,
      name: db.activities[hash][0],
      characterId: "2",
      startedAt: stamp(-300),
      mintedAt: stamp(),
      questEvidence,
      ...overrides,
    },
    activityUpdated: stamp(),
  });
  const ids = new Set();
  for (const path of paths.filter((p) => p.category === "主线" && !p.old)) {
    for (const [i, step] of path.steps.entries()) {
      assert.match(step.id, /^q[1-9]\d*$/);
      const hash = Number(step.id.slice(1));
      assert.equal(db.items[hash]?.[2], 12, step.id);
      assert(!ids.has(hash), step.id);
      ids.add(hash);
      const { activity } = session(path.hashes[0], [signal(hash)]);
      assert.deepEqual(
        routeEvidence(path, activity).map((e) => e.i),
        [i],
        step.id,
      );
    }
  }
  assert.equal(ids.size, 257);

  // New Light has several steps named 降临. Only a quest step hash distinguishes them.
  const descent = 2999697936;
  const a = signal(3605891814);
  const b = signal(3689779845, "CharacterProgressions");
  const locate = (...rows) => activityLocation(session(descent, rows));
  assert.equal(locate().jump, undefined);
  for (const [row, index] of [
    [a, 13],
    [b, 14],
  ]) {
    const live = locate(row);
    assert.equal(live.jump, index);
    assert.equal(live.origin, "任务目标匹配");
    assert.equal(live.evidence[0].signal.source, row.source);
    assert.equal(panelFeed(data, live).index, index);
  }
  const both = locate(a, b);
  assert.equal(both.conflict, true);
  assert.equal(both.jump, undefined);
  assert.deepEqual(
    both.evidence.map((e) => e.i),
    [13, 14],
  );
  const held = panelFeed(data, both, undefined, undefined, [], 12);
  assert.equal(held.index, 12);
  assert.equal(held.source, "任务待确认");
  assert.deepEqual(held.candidates, [13, 14]);
  for (const live of [both, locate(a)]) {
    const pinned = panelFeed(data, live, { key: "new-light", step: 10 });
    assert.equal(pinned.source, "手动固定");
    assert.equal(pinned.index, 10);
  }

  const arrival = 658166179;
  const byName = activityLocation(session(arrival, []));
  assert.equal(byName.origin, "任务名匹配");
  assert.equal(byName.jump, 0);
  const mismatch = activityLocation(session(arrival, [signal(1826993016)]));
  assert.equal(mismatch.conflict, true);
  assert.equal(mismatch.jump, undefined);
  assert.deepEqual(mismatch.missionMatches, [0]);
  assert.deepEqual(
    mismatch.evidence.map((e) => e.i),
    [1],
  );
  for (const row of [
    signal(a.itemHash, "Records"),
    signal(1826993016),
    { ...a, objectives: [] },
    {
      ...a,
      objectives: [{ objectiveHash: 42, progress: 2, completionValue: 2 }],
    },
  ]) {
    assert.deepEqual(locate(row).evidence, []);
    assert.equal(locate(row).jump, undefined);
  }
  const raid = activityLocation(session(2192826039, [a]));
  assert.equal(raid.origin, "活动匹配");
  assert.equal(raid.jump, undefined);
  assert.deepEqual(raid.evidence, []);
  for (const missing of ["characterId", "startedAt", "mintedAt"]) {
    assert.equal(
      activityLocation(session(descent, [a], { [missing]: undefined }))?.jump,
      undefined,
    );
  }
  assert.equal(
    activityLocation(session(descent, [a], { mintedAt: stamp(-161) })),
    undefined,
  );
  const expired = session(descent, [a], { mintedAt: stamp(-161) });
  assert.equal(
    activityLocation({ ...expired, activityUpdated: stamp(-161) }),
    undefined,
  );
  console.log(
    "Verified 257 quest steps, live sources, conflicting evidence, HUD pins and expiry",
  );
} finally {
  await server.close();
}

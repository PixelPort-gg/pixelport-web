// The daily sync must not unpublish a /mac/ page because production failed to answer
// (pixelport-app#931). These tests run pull-compat against a fake API and a fake clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import { apiClient, BLOCKER_APPIDS, busyWait, pullCompat, RETRY_PAUSES_MS } from '../scripts/pull-compat.mjs';

const QUARTER = 15 * 60_000;
const QUIET = { log() {}, warn() {} };
const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

// A clock that only moves when the code under test sleeps.
function fakeClock(start) {
  const clock = { t: start, now: () => clock.t, sleep: async (ms) => void (clock.t += ms) };
  return clock;
}

// A fake production API. `answer(kind, chunk, attempt)` returns a Response, or throws for a
// network error; `kind` is 'featured' or 'batch', `attempt` counts from 0 per request.
function fakeApi(clock, answer) {
  const calls = [];
  const attempts = new Map();
  const fetch = async (url, init = {}) => {
    const path = new URL(url).pathname;
    const chunk = init.body ? JSON.parse(init.body).appids : null;
    const key = chunk ? `batch:${chunk[0]}` : path;
    const n = attempts.get(key) ?? 0;
    attempts.set(key, n + 1);
    calls.push({ at: clock.now(), path, method: init.method ?? 'GET', chunk });
    return answer(path === '/v1/featured' ? 'featured' : 'batch', chunk, n);
  };
  return { fetch, calls, attempts };
}

const catalogueRow = (appid) => ({ appid, name: `Game ${appid}`, tier: 'playable', popularity: appid, recipe_hash: 'private' });
// What the last committed snapshot holds for a game: an older assessment.
const previousEntry = (appid) => ({
  appid, slug: `game-${appid}`, name: `Game ${appid}`, tier: 'candidate', verified_by: null,
  unsupported_reason: null, verified_on: null, verified_conditions: null, reason: '', popularity: appid, label: 'untested',
});
const batchAnswer = (catalogue, chunk) => json({ games: chunk.filter((a) => catalogue.has(a)).map(catalogueRow) });

test('busyWait keeps requests out of the 31 s before and the 90 s after each UTC quarter hour', () => {
  const q = Date.UTC(2026, 11, 14, 10, 15);
  assert.equal(busyWait(q), 90_000);
  assert.equal(busyWait(q + 89_999), 1);
  assert.equal(busyWait(q + 90_000), 0);
  assert.equal(busyWait(q + QUARTER - 31_001), 0);
  assert.equal(busyWait(q + QUARTER - 31_000), 121_000);
  assert.equal(busyWait(q + QUARTER - 1), 90_001);
});

test('a sync during a burst of refusals keeps every unlocked game\'s page', async () => {
  // 1,200 unlocked games plus the curated blockers make three batches of up to 500.
  const unlocked = Array.from({ length: 1200 }, (_, i) => 10_000 + i);
  const notInCatalogue = new Set([10_001, 10_700, 11_150]); // one per batch
  const catalogue = new Set(unlocked.filter((a) => !notInCatalogue.has(a)));
  // The last sync published every game it asks for, including the three the catalogue lost since.
  const previous = [...unlocked, ...BLOCKER_APPIDS].map(previousEntry);

  // Start 20 s before a quarter hour, when production refuses queries.
  const clock = fakeClock(Date.UTC(2026, 11, 14, 10, 15) - 20_000);
  const api = fakeApi(clock, (kind, chunk, attempt) => {
    if (kind === 'featured') return json({ unlocked, placements: [] });
    if (chunk[0] === unlocked[0]) return attempt < 2 ? json({ error: 'internal' }, 500) : batchAnswer(catalogue, chunk);
    if (chunk[0] === unlocked[500]) return json({ error: 'internal' }, 500); // never recovers
    throw new TypeError('fetch failed'); // third batch: network errors only
  });
  const client = apiClient({ fetch: api.fetch, now: clock.now, sleep: clock.sleep, log() {} });
  const result = await pullCompat({ client, previous, ...QUIET });

  // Every unlocked game the catalogue still has keeps its /mac/<slug>-<appid>/ page.
  const pages = new Map(result.games.map((g) => [`/mac/${g.slug}-${g.appid}/`, g]));
  for (const appid of catalogue) {
    const old = previousEntry(appid);
    assert.ok(pages.has(`/mac/${old.slug}-${appid}/`), `page of ${appid} was lost`);
  }
  // Only the game the catalogue was seen not to return is gone: 10_700 and 11_150 are in
  // failed batches, so nobody learned that they left the catalogue, and they keep their entry.
  assert.equal(result.games.filter((g) => unlocked.includes(g.appid)).length, unlocked.length - 1);

  // The first batch recovered on its third attempt and carries fresh data.
  assert.equal(api.attempts.get(`batch:${unlocked[0]}`), 3);
  assert.equal(pages.get('/mac/game-10000-10000/').tier, 'playable');
  assert.equal('recipe_hash' in pages.get('/mac/game-10000-10000/'), false);
  // A game the catalogue no longer returns is dropped, as a 404 always dropped it.
  assert.equal(pages.has('/mac/game-10001-10001/'), false);
  assert.deepEqual(result.absent, [10_001]);

  // The other two batches failed on every attempt, and their games kept the previous entry.
  for (const first of [unlocked[500], unlocked[1000]]) {
    assert.equal(api.attempts.get(`batch:${first}`), RETRY_PAUSES_MS.length + 1);
  }
  for (const appid of [10_500, 10_700, 11_000, 11_150, 11_199]) {
    assert.deepEqual(pages.get(`/mac/game-${appid}-${appid}/`), previousEntry(appid));
  }
  // The third batch holds the last 200 unlocked games and the curated blockers.
  assert.equal(result.kept.length, 500 + 200 + BLOCKER_APPIDS.length);

  // No request started in the busy window, and only the two public read routes were used.
  assert.ok(api.calls.length > 0);
  for (const c of api.calls) assert.equal(busyWait(c.at), 0, `request at ${new Date(c.at).toISOString()}`);
  assert.ok(api.calls[0].at >= Date.UTC(2026, 11, 14, 10, 15) + 90_000);
  for (const c of api.calls) {
    assert.ok(
      (c.method === 'GET' && c.path === '/v1/featured') || (c.method === 'POST' && c.path === '/v1/catalogue/batch'),
      `${c.method} ${c.path}`,
    );
  }
});

test('a failed lookup without a previous entry stops the sync with the count', async () => {
  const unlocked = [1, 2, 3];
  const clock = fakeClock(Date.UTC(2026, 11, 14, 10, 20));
  const api = fakeApi(clock, (kind) => (kind === 'featured' ? json({ unlocked }) : json({ error: 'internal' }, 500)));
  const client = apiClient({ fetch: api.fetch, now: clock.now, sleep: clock.sleep, log() {} });
  // Only game 1 was published before; 2, 3 and the curated blockers were not.
  const asked = unlocked.length + BLOCKER_APPIDS.length;
  await assert.rejects(
    pullCompat({ client, previous: [previousEntry(1)], ...QUIET }),
    (e) => {
      assert.ok(e.message.startsWith(`${asked - 1} of ${asked} lookups failed and have no previous entry to keep (1 more were kept)`), e.message);
      assert.match(e.message, /Stopping before anything is written or deployed/);
      return true;
    },
  );
});

test('a refusal that will not change is not retried, and the previous entry is kept', async () => {
  const unlocked = [1];
  const clock = fakeClock(Date.UTC(2026, 11, 14, 10, 20));
  const api = fakeApi(clock, (kind) => (kind === 'featured' ? json({ unlocked }) : json({ error: 'auth_required' }, 401)));
  const client = apiClient({ fetch: api.fetch, now: clock.now, sleep: clock.sleep, log() {} });
  const previous = [1, ...BLOCKER_APPIDS].map(previousEntry);
  const result = await pullCompat({ client, previous, ...QUIET });
  assert.equal(api.calls.filter((c) => c.path === '/v1/catalogue/batch').length, 1);
  assert.equal(result.kept.length, previous.length);
  assert.deepEqual(result.games.find((g) => g.appid === 1), previousEntry(1));
});

test('/v1/featured is retried when stale, and an answer without unlocked games is refused', async () => {
  const clock = fakeClock(Date.UTC(2026, 11, 14, 10, 20));
  let api = fakeApi(clock, (kind, chunk, attempt) => {
    if (kind === 'batch') return batchAnswer(new Set(chunk), chunk);
    return attempt === 0 ? json({ unlocked: [] }, 200, { 'x-mgp-stale': '1' }) : json({ unlocked: [7] });
  });
  let client = apiClient({ fetch: api.fetch, now: clock.now, sleep: clock.sleep, log() {} });
  const result = await pullCompat({ client, ...QUIET });
  assert.equal(api.attempts.get('/v1/featured'), 2);
  assert.ok(result.games.some((g) => g.appid === 7));

  api = fakeApi(clock, () => json({ placements: [] }));
  client = apiClient({ fetch: api.fetch, now: clock.now, sleep: clock.sleep, log() {} });
  await assert.rejects(pullCompat({ client, ...QUIET }), /no list of unlocked appids/);
});

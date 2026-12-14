// pull-compat.mjs — refresh the committed snapshot behind the /mac/ compat pages.
//
// Reads ONLY the public mgp-api and writes src/data/compat.json with a strict
// field whitelist including the raw assessment and its provenance. Recipe fields
// (engine/d3d/graphics/hashes/launch details) are never copied — the /mac/
// pages must stay tier-and-verdict only.
// Also snapshots /v1/featured's unlocked appids to scripts/enabled.json so the
// site can distinguish compatibility confidence from beta availability, and
// /v1/featured's site placements (paid partner slots) to src/data/placements.json.
//
// Game rows come from POST /v1/catalogue/batch, up to 500 per request. Its rows
// are the same as the `game` object of GET /v1/game/<appid>, without the recipe,
// so a recipe's min_app_version cannot refuse the site with 426.
// Production's database refuses queries around each UTC quarter hour, so no
// request starts in that window, and a failed request is retried after a pause.
// A game whose lookup still fails keeps its entry from the previous snapshot.
// A failed game without one had no page and stays out, named in a warning.
// A game the catalogue does not return is dropped. Only a failed or unusable
// /v1/featured answer stops the script, before anything is written.
//
// The daily sync (.github/workflows/sync.yml) runs this through `npm run sync`.
// Run it manually with `npm run refresh:compat`, review the diff, and commit it.
// Builds always render from the committed snapshot so they stay reproducible.

import { assessmentFields, publicBlockReason, isHidden } from '../src/lib/compatibility.mjs';
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const API = 'https://mgp-api.macgameport.workers.dev';
// Cloudflare Bot Fight Mode 403s library UAs — identify as a real browser.
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const SLEEP_MS = 200; // be polite to the worker
// The server's BATCH_MAX: 500 appids are one D1 query.
const BATCH_SIZE = 500;
// Production's D1 refuses queries just after each UTC quarter hour (pixelport-app#866).
// Same window as pixelport-app's paced fetch helpers: 31 s before to 90 s after.
const QUARTER_MS = 15 * 60_000;
const BUSY_BEFORE_MS = 31_000;
const BUSY_AFTER_MS = 90_000;
// Pauses before the 2nd, 3rd and 4th attempt of a request: about 2.5 minutes in all.
export const RETRY_PAUSES_MS = [15_000, 45_000, 90_000];
const REQUEST_TIMEOUT_MS = 30_000;

// Preserve the existing search-target set. The raw assessment, including a
// recorded reason, determines the label; presence in this set proves nothing.
export const BLOCKER_APPIDS = [
  3932890, // Escape from Tarkov (Steam release — trending 2026-07; BattlEye kernel)
  236390, // War Thunder
  252490, // Rust
  1172470, // Apex Legends
  271590, // Grand Theft Auto V
  1085660, // Destiny 2
  578080, // PUBG: BATTLEGROUNDS
  359550, // Rainbow Six Siege X
  1245620, // Elden Ring
  381210, // Dead by Daylight
  1517290, // Battlefield 2042
  1203220, // NARAKA: BLADEPOINT
  1599340, // Lost Ark
  1063730, // New World: Aeternum
  594650, // Hunt: Showdown 1896
  1097150, // Fall Guys
  221100, // DayZ
  1240440, // Halo Infinite
  1811260, // EA SPORTS FIFA 23
  1938090, // Call of Duty: Modern Warfare II
  2669320, // EA SPORTS FC 25
];

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Milliseconds until a request may start at `nowMs`: 0 outside the busy window.
export function busyWait(nowMs) {
  const phase = nowMs % QUARTER_MS;
  if (phase < BUSY_AFTER_MS) return BUSY_AFTER_MS - phase;
  if (phase >= QUARTER_MS - BUSY_BEFORE_MS) return QUARTER_MS + BUSY_AFTER_MS - phase;
  return 0;
}

// 5xx, 408 and 429 are worth another try; another 4xx answers the same next time.
const retryable = (status) => status >= 500 || status === 408 || status === 429;

// A public API client that paces requests, stays out of the busy window and
// retries. `fetch`, `now` and `sleep` are injectable for tests.
export function apiClient({ fetch = globalThis.fetch, now = Date.now, sleep = defaultSleep, pauses = RETRY_PAUSES_MS, log = console.warn } = {}) {
  let nextStart = 0;
  async function waitTurn() {
    for (;;) {
      const t = now();
      const wait = Math.max(nextStart - t, busyWait(t));
      if (wait <= 0) break;
      await sleep(wait);
    }
    nextStart = now() + SLEEP_MS;
  }
  // One attempt: { body } on success, else { failure, retry }.
  async function attempt(path, init) {
    let res;
    try {
      res = await fetch(`${API}${path}`, {
        ...init,
        headers: { 'User-Agent': UA, ...init.headers },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (e) {
      return { failure: `network error: ${e.message}`, retry: true };
    }
    if (!res.ok) return { failure: `HTTP ${res.status}`, retry: retryable(res.status) };
    // The worker may answer a failed read from its cache, marked stale.
    if (res.headers.get('x-mgp-stale') === '1') return { failure: 'stale cached answer', retry: true };
    try {
      return { body: await res.json() };
    } catch (e) {
      return { failure: `unreadable body: ${e.message}`, retry: true };
    }
  }
  async function request(path, init = {}) {
    for (let n = 0; ; n++) {
      await waitTurn();
      const { body, failure, retry } = await attempt(path, init);
      if (!failure) return body;
      if (!retry || n >= pauses.length) throw new Error(`${path}: ${failure} after ${n + 1} attempt(s)`);
      log(`  ${path}: ${failure}, retrying in ${pauses[n] / 1000} s`);
      await sleep(pauses[n]);
    }
  }
  return {
    featured: () => request('/v1/featured'),
    async batch(appids) {
      const body = await request('/v1/catalogue/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appids }),
      });
      if (!Array.isArray(body?.games)) throw new Error('/v1/catalogue/batch: answer has no games list');
      return body.games;
    },
  };
}

const slugify = (name) =>
  name
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'game';

// Site style rule: no em dashes anywhere in rendered copy. API reasons arrive
// with them, so normalize deterministically: the first " — " becomes ": ",
// later ones become ", ", and any unspaced "—" becomes "-".
function deDash(s) {
  let first = true;
  return s
    .replace(/\s+—\s+/g, () => {
      const sep = first ? ': ' : ', ';
      first = false;
      return sep;
    })
    .replace(/—/g, '-');
}

// Only the whitelisted public fields of a catalogue row are persisted.
function snapshotRow(g) {
  return {
    appid: g.appid,
    slug: slugify(g.name),
    name: g.name,
    // A hidden row keeps its page and passes on its reason only: no label, no evidence.
    ...assessmentFields(isHidden(g) ? { unsupported_reason: g.unsupported_reason } : g),
    reason: publicBlockReason(g.unsupported_reason),
    popularity: g.popularity ?? 0,
  };
}

// Reads production and returns the new snapshot. `previous` is the game list of
// the last snapshot. Throws, so that nothing is written, when /v1/featured
// cannot be read or gives no unlocked appids.
export async function pullCompat({ client, previous = [], log = console.log, warn = console.warn }) {
  const featured = await client.featured();
  // An empty or missing list would unpublish every page: refuse it.
  if (!Array.isArray(featured?.unlocked) || !featured.unlocked.length || !featured.unlocked.every(Number.isInteger)) {
    throw new Error('/v1/featured: answer has no list of unlocked appids, or an empty one');
  }
  const unlocked = featured.unlocked;
  // Partner placements ride along on /v1/featured as {id, appid, surface, slot,
  // label}. Only the site_* surfaces are persisted (the app has its own), and
  // the key may be absent on older servers, so it defaults to an empty list.
  const placements = (Array.isArray(featured.placements) ? featured.placements : [])
    .filter(
      (p) =>
        p &&
        typeof p.id === 'string' &&
        p.id &&
        Number.isInteger(p.appid) &&
        typeof p.surface === 'string' &&
        p.surface.startsWith('site_'),
    )
    .map((p) => ({
      id: p.id,
      appid: p.appid,
      surface: p.surface,
      slot: Number.isInteger(p.slot) ? p.slot : 0,
      label: typeof p.label === 'string' && p.label.trim() ? deDash(p.label.trim()) : 'Partner',
    }))
    .sort((a, b) => a.surface.localeCompare(b.surface) || a.slot - b.slot);
  const appids = [...new Set([...unlocked, ...BLOCKER_APPIDS])];
  log(`Fetching ${appids.length} games (${unlocked.length} unlocked + curated blockers)…`);

  const before = new Map(previous.map((g) => [g.appid, g]));
  const games = [];
  const kept = []; // lookup failed, previous entry kept
  const missing = []; // lookup failed, no previous entry: it had no page, and still has none
  const absent = []; // not in the catalogue: dropped, as a 404 always was
  for (let i = 0; i < appids.length; i += BATCH_SIZE) {
    const chunk = appids.slice(i, i + BATCH_SIZE);
    let rows;
    try {
      rows = await client.batch(chunk);
    } catch (e) {
      warn(`  lookup of ${chunk.length} games failed: ${e.message}`);
      for (const appid of chunk) {
        const old = before.get(appid);
        if (old) {
          games.push(old);
          kept.push(appid);
        } else missing.push(appid);
      }
      continue;
    }
    const byAppid = new Map(rows.filter((g) => Number.isInteger(g?.appid)).map((g) => [g.appid, g]));
    for (const appid of chunk) {
      const g = byAppid.get(appid);
      if (!g?.name) {
        absent.push(appid);
        continue;
      }
      games.push(snapshotRow(g));
    }
  }
  if (absent.length) log(`  not in the catalogue, dropped: ${absent.join(', ')}`);
  // GitHub Actions annotations, so the run summary shows them.
  if (kept.length) {
    warn(`::warning::${kept.length} of ${appids.length} lookups failed; their entries were kept from the previous snapshot.`);
  }
  if (missing.length) {
    warn(
      `::warning::${missing.length} of ${appids.length} lookups failed for games without an entry in the previous ` +
        `snapshot; they stay without a page until a later sync reads them: ${missing.join(', ')}`,
    );
  }

  games.sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));
  return { unlocked, placements, games, kept, missing, absent };
}

const here = dirname(fileURLToPath(import.meta.url));
const COMPAT_FILE = join(here, '../src/data/compat.json');

async function main() {
  const previous = existsSync(COMPAT_FILE) ? JSON.parse(readFileSync(COMPAT_FILE, 'utf8')).games ?? [] : [];
  const { unlocked, placements, games } = await pullCompat({ client: apiClient(), previous });
  const out = {
    fetched_at: new Date().toISOString().slice(0, 10),
    source: `${API} (public catalogue API)`,
    games,
  };
  writeFileSync(COMPAT_FILE, JSON.stringify(out, null, 1) + '\n');
  writeFileSync(join(here, 'enabled.json'), JSON.stringify([...new Set(unlocked)].sort((a, b) => a - b)) + '\n');
  writeFileSync(
    join(here, '../src/data/placements.json'),
    JSON.stringify({ fetched_at: out.fetched_at, placements }, null, 1) + '\n',
  );
  const counts = games.reduce((m, g) => ((m[g.tier] = (m[g.tier] || 0) + 1), m), {});
  console.log(`Wrote ${games.length} games to src/data/compat.json`, counts);
  console.log(`Wrote ${placements.length} site placements to src/data/placements.json`);
}

// Tests import this module; only a direct run pulls and writes.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

// Compare the verdict of every game page between two builds, e.g. main and this branch:
//   node scripts/compare-verdicts.mjs <before-dist> <after-dist>
// Reads the badge of /games/<slug>/ and the "Current verdict" of /mac/<slug>/ pages.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const [before, after] = process.argv.slice(2);
if (!before || !after) throw new Error('usage: compare-verdicts.mjs <before-dist> <after-dist>');

const clean = s => s.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
function verdicts(dist) {
  const out = new Map();
  for (const family of ['games', 'mac']) {
    const dir = join(dist, family);
    if (!existsSync(dir)) continue;
    for (const slug of readdirSync(dir)) {
      const file = join(dir, slug, 'index.html');
      if (!existsSync(file)) continue;
      const html = readFileSync(file, 'utf8');
      const m = family === 'games'
        ? html.match(/class="game-tier-badge[^"]*"[^>]*>([\s\S]*?)<\/span>\s*<h1/)
        : html.match(/Current verdict<\/small><strong[^>]*>([\s\S]*?)<\/strong>/);
      if (m) out.set(`/${family}/${slug}/`, clean(m[1]).replace(/ on Mac$/, ''));
    }
  }
  return out;
}

// Old and new words on one scale: a gameplay claim ranks above an untested page, a block below.
const RANK = {
  Verified: 3, 'PixelPort verified': 3, Playable: 2, 'Player-tested': 2, 'Needs attention': 1, 'Issues reported': 1,
  Untested: 0, Unsupported: -1, 'Not supported': -1, Blocked: -1,
};
const isNo = v => RANK[v] === -1;
const a = verdicts(before), b = verdicts(after);
const result = { noLost: [], blockedNew: [], better: [], dropped: [], added: [] };
for (const [route, v] of a) {
  if (!b.has(route)) { result.dropped.push(route); continue; }
  const w = b.get(route);
  if (isNo(v) && !isNo(w)) result.noLost.push(`${route} ${v} -> ${w}`);
  if (!isNo(v) && isNo(w)) result.blockedNew.push(`${route} ${v} -> ${w}`);
  if (v in RANK && w in RANK && RANK[w] >= 2 && RANK[w] > RANK[v]) result.better.push(`${route} ${v} -> ${w}`); // a stronger gameplay claim
}
for (const route of b.keys()) if (!a.has(route)) result.added.push(`${route} ${b.get(route)}`);
console.log(`pages: ${a.size} before, ${b.size} after`);
for (const [key, list] of Object.entries(result)) {
  console.log(`${key}: ${list.length}`);
  for (const line of list.sort()) console.log(`  ${line}`);
}

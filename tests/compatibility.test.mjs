import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, cpSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertFixtureMatchesUpstream } from '../scripts/check-contract-fixtures.mjs';
import { compatibilityLabel, parseProvenance, assessmentFields, withCompatibility, compatibilityMeta, labelOrder, isTested, publicBlockReason, HIDDEN_TIERS, isHidden } from '../src/lib/compatibility.mjs';

// Unmodified app contract at b6d6833e (unchanged since b3d0c8b9). The website reads labels, not assessment writes.
const fixtureBytes = readFileSync(new URL('./fixtures/compatibility.json', import.meta.url));
const fixtures = JSON.parse(fixtureBytes);
test('fixture copy matches the pinned upstream blob and rejects drift', () => {
  assert.doesNotThrow(() => assertFixtureMatchesUpstream(fixtureBytes));
  assert.throws(() => assertFixtureMatchesUpstream(Buffer.concat([fixtureBytes, Buffer.from('\n')])), /Compatibility fixtures differ from upstream blob/);
});
assert.equal(fixtures.contract, 'compatibility-labels/1');
for (const c of fixtures.provenance_cases) test(`provenance: ${c.verified_by}`, () => {
  assert.deepEqual(parseProvenance(c.verified_by), { head: c.head, tail: c.tail });
});
for (const c of fixtures.label_cases) test(`label: ${c.name}`, () => {
  assert.equal(compatibilityLabel(c.row), c.label);
  // Exercise the whitelist used by API/D1 snapshots, including missing fields.
  assert.equal(withCompatibility(assessmentFields(c.row)).label, c.label);
  assert.equal(compatibilityLabel({ ...c.row, unlocked: true }), c.label);
});
test('five public labels and canonical copy', () => {
  assert.deepEqual(labelOrder.map(k => compatibilityMeta[k].label), ['PixelPort verified', 'Player-tested', 'Issues reported', 'Untested', 'Blocked']);
});
test('only accepted gameplay qualifies a recommendation', () => {
  assert.equal(isTested({ tier: 'verified' }), false);
  assert.equal(isTested({ tier: 'playable', verified_by: 'ai' }), false);
  assert.equal(isTested({ tier: 'playable', verified_by: 'community' }), true);
  assert.equal(isTested({ tier: 'verified', verified_by: 'pixelport', unsupported_reason: 'Established limitation' }), false);
});
test('public snapshot preserves cleared fields and excludes recipe internals', () => {
  const old = { tier: 'verified', verified_by: 'pixelport', unsupported_reason: 'Old limitation' };
  const current = assessmentFields({ tier: 'candidate', verified_by: null, unsupported_reason: null, recipe_hash: 'private', launch: 'private' });
  assert.equal(compatibilityLabel({ ...old, ...current }), 'untested');
  assert.equal(current.verified_by, null);
  assert.equal(current.unsupported_reason, null);
  assert.equal('recipe_hash' in current, false);
  assert.equal('launch' in current, false);
});

test('an imported machine reason does not invent a public anti-cheat cause', () => {
  const row = { unsupported_reason: 'auto-imported; archetype unreal|eac-kernel; source PCGW' };
  assert.equal(compatibilityLabel(row), 'blocked');
  assert.equal(publicBlockReason(row.unsupported_reason).includes('eac-kernel'), false);
});

test('a hidden row with a reason stays hidden membership', () => {
  assert.deepEqual([...HIDDEN_TIERS].sort(), ['catalogued', 'hidden']);
  const row = { tier: 'catalogued', verified_by: null, unsupported_reason: 'Not a standalone game (dlc)' };
  assert.equal(compatibilityLabel(row), 'blocked', 'the contract alone would read a label');
  assert.equal(isHidden(row), true);
  assert.equal(isHidden({ tier: 'hidden' }), true);
  assert.equal(isHidden({ tier: 'candidate', unsupported_reason: 'x' }), false);
});

test('a hidden production row adds no page and passes on its reason only', () => {
  // Run the catalogue builder on a copy of the site's data twice: without any hidden rows, and
  // with hidden rows that carry reasons and evidence. Resident Evil 5 (352000) has no page from the
  // site's own data, Elden Ring (1245620) has one, Total War: SHOGUN 2 (201270) has no reason.
  const root = new URL('..', import.meta.url).pathname;
  const run = inject => {
    const dir = mkdtempSync(join(tmpdir(), 'pp-hidden-'));
    try {
      for (const d of ['scripts', 'src/lib', 'src/data', 'public']) cpSync(join(root, d), join(dir, d), { recursive: true });
      const seedPath = join(dir, 'scripts/catalogue-assessments.json');
      const seed = JSON.parse(readFileSync(seedPath, 'utf8'));
      seed.games = seed.games.filter(g => !HIDDEN_TIERS.has(g.tier));
      if (inject) seed.games.push(
        { appid: 352000, tier: 'catalogued', verified_by: null, unsupported_reason: 'Not a standalone game (dlc) - belongs to its base game.', verified_on: null, verified_conditions: null },
        { appid: 1245620, tier: 'catalogued', verified_by: 'pixelport', unsupported_reason: 'Kernel EAC does not load on macOS.', verified_on: '2026-12-01', verified_conditions: 'hidden evidence' },
        { appid: 201270, tier: 'hidden', verified_by: 'pixelport', unsupported_reason: null, verified_on: '2026-12-01', verified_conditions: 'hidden evidence' });
      writeFileSync(seedPath, JSON.stringify(seed));
      execFileSync(process.execPath, [join(dir, 'scripts/build-catalogue.mjs')], { stdio: 'pipe' });
      const read = p => JSON.parse(readFileSync(join(dir, p), 'utf8'));
      return { grid: read('public/catalogue-grid.json'), pages: read('src/data/catalogue.json'), curated: read('src/data/games.resolved.json'), compat: read('src/data/compat.json').games };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };
  const plain = run(false), hidden = run(true);
  const routes = b => [...b.pages.map(g => `/games/${g.slug}/`), ...b.curated.map(g => `/games/${g.slug}/`), ...b.compat.map(g => `/mac/${g.slug}-${g.appid}/`)].sort();
  assert.deepEqual(routes(hidden), routes(plain), 'hidden rows add or remove no page');
  assert.equal(hidden.pages.some(g => g.appid === 352000), false, 'a hidden reason creates no page');
  const gridOf = (b, id) => b.grid.filter(g => g.appid === id);
  assert.deepEqual(gridOf(hidden, 352000), gridOf(plain, 352000), 'a row without a page is unchanged');
  assert.deepEqual(gridOf(hidden, 201270), gridOf(plain, 201270), 'a hidden row without a reason changes nothing');
  const elden = hidden.pages.find(g => g.appid === 1245620);
  assert.equal(elden.label, 'blocked');
  assert.equal(elden.unsupported_reason, 'Kernel EAC does not load on macOS.');
  assert.equal(elden.verified_by, null, 'no provenance passes on');
  assert.equal(elden.verified_on, null, 'no evidence passes on');
  assert.equal(JSON.stringify(hidden).includes('hidden evidence'), false);
});

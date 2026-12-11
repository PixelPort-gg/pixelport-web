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

test('a hidden production row changes no page and no label, only a Blocked page\'s reason', () => {
  // Run the catalogue builder on a copy of the site's data: once without hidden rows, once with
  // the committed hidden rows plus three more that carry reasons and evidence. Resident Evil 5
  // (352000) and Sonic 3 & Knuckles (71162) are not Blocked by the site's data; Elden Ring
  // (1245620) is, from its bundled-catalogue grade.
  const root = new URL('..', import.meta.url).pathname;
  const run = inject => {
    const dir = mkdtempSync(join(tmpdir(), 'pp-hidden-'));
    try {
      for (const d of ['scripts', 'src/lib', 'src/data', 'public']) cpSync(join(root, d), join(dir, d), { recursive: true });
      const seedPath = join(dir, 'scripts/catalogue-assessments.json');
      const seed = JSON.parse(readFileSync(seedPath, 'utf8'));
      const extra = [
        { appid: 352000, tier: 'catalogued', verified_by: null, unsupported_reason: 'Not a standalone game (dlc) - belongs to its base game.', verified_on: null, verified_conditions: null },
        { appid: 71162, tier: 'catalogued', verified_by: 'pixelport', unsupported_reason: 'Not a standalone game (dlc) - belongs to its base game', verified_on: '2026-12-01', verified_conditions: 'hidden evidence' },
        { appid: 1245620, tier: 'catalogued', verified_by: 'pixelport', unsupported_reason: 'Kernel EAC does not load on macOS.', verified_on: '2026-12-01', verified_conditions: 'hidden evidence' },
      ];
      seed.games = inject
        ? seed.games.filter(g => !extra.some(x => x.appid === g.appid)).concat(extra)
        : seed.games.filter(g => !HIDDEN_TIERS.has(g.tier));
      writeFileSync(seedPath, JSON.stringify(seed));
      execFileSync(process.execPath, [join(dir, 'scripts/build-catalogue.mjs')], { stdio: 'pipe' });
      const read = p => JSON.parse(readFileSync(join(dir, p), 'utf8'));
      const pages = new Map();
      for (const g of read('src/data/catalogue.json')) pages.set(`/games/${g.slug}/`, g);
      for (const g of read('src/data/games.resolved.json')) pages.set(`/games/${g.slug}/`, g);
      for (const g of read('src/data/compat.json').games) pages.set(`/mac/${g.slug}-${g.appid}/`, g);
      return { pages, grid: read('public/catalogue-grid.json') };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };
  const plain = run(false), hidden = run(true);
  assert.deepEqual([...hidden.pages.keys()].sort(), [...plain.pages.keys()].sort(), 'hidden rows add or remove no page');
  for (const [route, page] of hidden.pages) {
    const before = plain.pages.get(route);
    assert.equal(page.label, before.label, `${route}: a hidden row changed the label`);
    for (const key of ['tier', 'verified_by', 'verified_on', 'verified_conditions']) assert.equal(page[key], before[key], `${route}: ${key} changed`);
    if (page.label !== 'blocked') assert.equal(page.unsupported_reason, before.unsupported_reason, `${route}: reason changed on a page that is not Blocked`);
  }
  assert.deepEqual(hidden.grid.map(g => [g.slug, g.label]), plain.grid.map(g => [g.slug, g.label]), 'grid labels changed');
  assert.equal(hidden.pages.get('/games/sonic-3-amp-knuckles/').label, plain.pages.get('/games/sonic-3-amp-knuckles/').label);
  assert.notEqual(hidden.pages.get('/games/sonic-3-amp-knuckles/').label, 'blocked');
  const elden = hidden.pages.get('/games/elden-ring/');
  assert.equal(elden.label, 'blocked');
  assert.equal(elden.unsupported_reason, 'Kernel EAC does not load on macOS.', 'the hidden row words the reason');
  assert.equal(plain.pages.get('/games/elden-ring/').unsupported_reason, 'Easy Anti-Cheat (kernel)', 'the site names the cause without it');
  assert.equal(JSON.stringify([...hidden.pages.values()]).includes('hidden evidence'), false);

  // The site's own block data holds as on the live site. Concord (907630) is Denied in the
  // AreWeAntiCheatYet data and has no production row; The Finals (2073850) has a curated blocker
  // and a visible production row without a reason.
  const seed = JSON.parse(readFileSync(new URL('../scripts/catalogue-assessments.json', import.meta.url), 'utf8')).games;
  assert.equal(seed.some(g => g.appid === 907630), false);
  const concord = plain.pages.get('/games/concord/');
  assert.equal(concord.label, 'blocked');
  assert.equal(concord.unsupported_reason, 'Easy Anti-Cheat');
  const finalsRow = seed.find(g => g.appid === 2073850);
  assert.ok(finalsRow && !finalsRow.unsupported_reason, 'a visible production row without a reason');
  const finals = plain.pages.get('/games/the-finals/');
  assert.equal(finals.label, 'blocked');
  assert.match(finals.unsupported_reason, /Easy Anti-Cheat/);
  assert.equal(plain.pages.get('/mac/the-finals-2073850/').label, 'blocked', 'its /mac/ page agrees');

  // Fortnite and Valorant have curated blockers and no Steam AppID, so only the curated-cause
  // branch of assess() keeps them Blocked.
  for (const [slug, cause] of [['fortnite', /Epic has chosen not to enable/], ['valorant', /Vanguard/]]) {
    const page = plain.pages.get(`/games/${slug}/`);
    assert.equal(page.appid, null, `${slug} has no AppID`);
    assert.equal(page.label, 'blocked', `${slug} stays Blocked`);
    assert.match(page.unsupported_reason, cause, `${slug} keeps its curated reason`);
  }
});

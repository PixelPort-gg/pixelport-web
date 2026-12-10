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

test('a hidden production row adds no page and changes no existing page', () => {
  // Run the catalogue builder twice on a copy of the site's data: once as committed, once with
  // hidden rows that carry reasons, for a DLC without a page (Resident Evil 5, 352000) and for
  // games with live pages (Elden Ring 1245620, Total War: SHOGUN 2 201270). Outputs must match.
  const root = new URL('..', import.meta.url).pathname;
  const run = inject => {
    const dir = mkdtempSync(join(tmpdir(), 'pp-hidden-'));
    try {
      for (const d of ['scripts', 'src/lib', 'src/data']) cpSync(join(root, d), join(dir, d), { recursive: true });
      mkdirSync(join(dir, 'public'));
      const seedPath = join(dir, 'scripts/catalogue-assessments.json');
      const seed = JSON.parse(readFileSync(seedPath, 'utf8'));
      if (inject) {
        seed.games = seed.games.filter(g => ![352000, 1245620, 201270].includes(g.appid)).concat(
          { appid: 352000, tier: 'catalogued', verified_by: null, unsupported_reason: 'Not a standalone game (dlc) - belongs to its base game.', verified_on: null, verified_conditions: null },
          { appid: 1245620, tier: 'catalogued', verified_by: 'pixelport', unsupported_reason: 'Kernel EAC does not load on macOS.', verified_on: '2026-12-01', verified_conditions: 'hidden' },
          { appid: 201270, tier: 'hidden', verified_by: 'pixelport', unsupported_reason: null, verified_on: '2026-12-01', verified_conditions: 'hidden' });
        writeFileSync(seedPath, JSON.stringify(seed));
      }
      execFileSync(process.execPath, [join(dir, 'scripts/build-catalogue.mjs')], { stdio: 'pipe' });
      return ['public/catalogue-grid.json', 'src/data/catalogue.json', 'src/data/games.resolved.json', 'src/data/compat.json']
        .map(p => { try { return readFileSync(join(dir, p), 'utf8'); } catch { return null; } });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };
  const plain = run(false), withHidden = run(true);
  for (const [i, name] of ['grid', 'catalogue', 'curated', 'compat'].entries()) assert.equal(withHidden[i], plain[i], `${name} changed`);
  assert.doesNotMatch(withHidden.join(''), /Not a standalone game|Kernel EAC does not load/);
});

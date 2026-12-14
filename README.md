# Pixel Port — website

Marketing + catalogue + docs for Pixel Port (https://pixelport.gg). Deploys to Cloudflare Pages.
Separate from the macOS app repo. Brand: Deep Amethyst (amethyst #9268FF / teal #3FD6CE on deep violet-black).

## Stack
Astro 7 + Tailwind v4 + MDX + sitemap. Static output (zero-JS pages → fast + SEO).

## Develop
```
npm install
npm run dev      # local dev
npm run build    # static build -> dist/
npm run preview  # serve the build
```

## Structure
- `/`              landing (animated mark hero, honest-compat pitch, download)
- `/games`         catalogue index  ·  `/games/[slug]` per-game "play X on Mac" guide (JSON-LD)
- `/docs`          how the runtime/recipes/tiers work (content collection)
- `/blog`          updates (content collection)
- `/stats`         porting stats
- `src/data/games.json`  the game-page source (wire to the live catalogue later)

## Compatibility labels

The website implements [compatibility-labels/1](https://github.com/PixelPort-gg/pixelport-app/blob/b6d6833e/server/contracts/compatibility/README.md). `src/lib/compatibility.mjs` resolves `tier`, `verified_by` and `unsupported_reason` into Untested, Player-tested, PixelPort verified, Issues reported or Blocked. Availability remains separate.

`pull-d1.mjs` saves complete assessments to `scripts/catalogue-assessments.json`; `pull-compat.mjs` preserves the same public fields for `/mac` pages. `pull-compat.mjs` reads production outside the busy window around each UTC quarter hour and retries failed requests. A game whose lookup still fails keeps its entry from the previous `src/data/compat.json`. A failed game without an entry there had no page and stays without one; the log names it in a warning. Within `pull-compat.mjs`, only a failed `/v1/featured`, or one without unlocked appids, stops the sync before the deploy. `build-catalogue.mjs` applies the complete assessment to both page families, including explicit nulls that clear old claims or reasons. The committed seed is production's public catalogue manifest of 10 December 2026, limited to the AppIDs this site uses; the next normal sync replaces it with D1. A row that production hides (contract tiers `catalogued` and `hidden`) never decides a page or a label: Blocked comes from a visible production row with a reason or from the site's own data (curated blockers, `served-unsupported.json`, Broken or Denied in `awacy.json`, a bundled-catalogue `unsupported` grade with its anti-cheat); the site's own block holds unless a visible production row gives a label of its own. `node scripts/compare-verdicts.mjs <before-dist> <after-dist>` compares the verdict of every game page between two builds. A hidden row may only word the reason of a page that is Blocked anyway. `public/_redirects` sends duplicate URLs of hidden rows to the game's main page, and the builder does not build those URLs. `refresh-base.mjs [path-to-app-catalogue.json]` also preserves the assessment fields. The former verified-only ID list retains old page URLs and never earns a label.

Run `npm test` for every shared provenance and label fixture, plus website regressions. After `npm run build`, run `npm run test:pages` for the five representative labels, availability, structured data, help and historical announcements. Fixtures in `tests/fixtures/compatibility.json` are copied unchanged from app `b6d6833e643bfb356f763245b3df3b4d96a81ac4`, the same blob as at `b3d0c8b9`. Both `npm test` and `npm run build` check their Git blob digest against upstream `50f0d39f34d3a2455b19aad167b959541bf4e46a`, pinned in `scripts/check-contract-fixtures.mjs`. The check is offline and fails on any byte drift. It deliberately targets that contract revision rather than following app `main`. To adopt a newer contract, verify its upstream blob and update the reader, fixtures and source pin together.

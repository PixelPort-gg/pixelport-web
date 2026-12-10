// Supporters who asked to be named: the one source for the list on /support.
//
// A name goes in only when its owner asks, and comes out when its owner asks.
// Add it exactly as the supporter wrote it. With no names at all, the page
// leaves the whole section out.
//
// The macOS app ships its own copy of the Founding Partner names
// (SupporterCredits in SupporterTiers.swift, pixelport-app). Add or remove a
// Founding Partner in both places; the app's copy follows at its next release.

export const supporters = {
  /** @type {string[]} Display names, in the order they joined. */
  foundingPartners: [],
  /** @type {string[]} Display names, in the order they joined. */
  insiders: [],
};

/** Trimmed names in listed order, with blanks and repeats left out. */
function clean(names, seen) {
  const kept = [];
  for (const value of Array.isArray(names) ? names : []) {
    if (typeof value !== 'string') continue;
    const name = value.trim();
    const key = name.toLowerCase();
    if (name === '' || seen.has(key)) continue;
    seen.add(key);
    kept.push(name);
  }
  return kept;
}

/**
 * The groups the page shows, highest tier first. A name listed under both
 * tiers appears once, under Founding Partners. Groups without names are left out.
 * @returns {{ title: string, names: string[] }[]}
 */
export function listedSupporters(data = supporters) {
  const seen = new Set();
  return [
    { title: 'Founding Partners', names: clean(data.foundingPartners, seen) },
    { title: 'Insiders', names: clean(data.insiders, seen) },
  ].filter((group) => group.names.length > 0);
}

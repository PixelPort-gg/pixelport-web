// Monthly support tiers: the one source for the /support page, the footer link,
// and the /support/join/<id> addresses that the macOS app opens.
//
// TO OPEN SUPPORT: paste each tier's checkout link into `checkoutUrl`, and the
// provider's customer portal link into `manageUrl`, then deploy. Nothing else
// needs to change.
//
// Until then support stays dark. A tier without a link is left off the page and
// its /support/join/<id> address falls back to /support. With no links at all,
// /support shows a short "not open yet" note, the footer link is left out, and
// the page asks search engines not to index it.
//
// `id` is a public address. The macOS app ships the same ids (SupporterTiers.swift
// in pixelport-app) and opens /support/join/<id>, so renaming one strands every
// installed copy on the fallback. Names, prices, rewards and links can change
// freely; the app's own copy of the names, prices and rewards follows at its
// next release.

/**
 * @typedef {object} SupportTier
 * @property {string} id           Slug used in /support/join/<id>.
 * @property {string} name
 * @property {number} monthlyUsd   Whole US dollars a month.
 * @property {string} checkoutUrl  The provider's hosted checkout link; empty hides the tier.
 * @property {string[]} rewards
 */

export const support = {
  /** Named in the page copy as the company that takes the payment. */
  provider: 'Stripe',
  /** Where a supporter changes tier or cancels; empty leaves that link off the page. */
  manageUrl: 'https://billing.stripe.com/p/login/6oUdR89cW1P73uIdLQ6wE00',
  /** @type {SupportTier[]} */
  tiers: [
    {
      id: 'supporter',
      name: 'Supporter',
      monthlyUsd: 3,
      checkoutUrl: 'https://buy.stripe.com/eVq6oGbl43XffdqdLQ6wE02',
      rewards: [
        'Supporter role and colour in the Pixel Port Discord',
        'A shout-out when you join, if you want it',
      ],
    },
    {
      id: 'insider',
      name: 'Insider',
      monthlyUsd: 15,
      checkoutUrl: 'https://buy.stripe.com/eVqcN4cp8fFX0iw6jo6wE01',
      rewards: [
        'Everything in Supporter',
        'Insider role and the private supporters channel',
        'A behind-the-scenes update every month',
        'A vote each month on which games we test next',
        'Your name on pixelport.gg, if you want it',
      ],
    },
    {
      id: 'founding-partner',
      name: 'Founding Partner',
      monthlyUsd: 45,
      checkoutUrl: 'https://buy.stripe.com/6oUdR89cW1P73uIdLQ6wE00',
      rewards: [
        'Everything in Insider',
        'A Founding Partner role that you keep, offered only during the beta',
        'Your name in the app credits, if you want it',
        'One game of your choice on each monthly ballot',
      ],
    },
  ],
};

/** A usable link is an absolute https URL; anything else counts as "not set". */
function httpsUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

/** The tiers a visitor can join right now, in listed order. */
export function liveTiers(data = support) {
  return data.tiers.filter((tier) => httpsUrl(tier.checkoutUrl) !== null);
}

/** The checkout link for one tier id, or null when that tier is not open. */
export function checkoutUrlFor(id, data = support) {
  const tier = data.tiers.find((candidate) => candidate.id === id);
  return tier ? httpsUrl(tier.checkoutUrl) : null;
}

/** The customer portal link, or null when it is not set. */
export function manageUrlFor(data = support) {
  return httpsUrl(data.manageUrl);
}

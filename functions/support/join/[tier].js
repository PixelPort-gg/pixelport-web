// GET /support/join/<tier>
//
// Sends a supporter straight to that tier's hosted checkout. The macOS app and
// the /support page both link here rather than to the payment provider, so the
// checkout links live in one place (src/data/support.js) and can change, or
// move to another provider, without an app release.
//
// Nothing from the request is forwarded: no query string, no referrer, no
// identifier. An unknown tier, or one whose link is not set yet, lands on
// /support, which explains what is open.
import { checkoutUrlFor } from '../../../src/data/support.js';

export function onRequest({ params, request }) {
  const tier = typeof params.tier === 'string' ? params.tier : '';
  const target = checkoutUrlFor(tier) ?? new URL('/support', request.url).toString();

  return new Response(null, {
    status: 302,
    headers: {
      Location: target,
      // The destination follows a deploy, so no browser or edge copy may outlive it.
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

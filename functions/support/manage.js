// GET /support/manage
//
// Sends an existing supporter to the payment provider's customer portal, where
// they change tier or cancel. Like /support/join/<tier>, it forwards nothing
// from the request, and falls back to /support while the link is not set.
import { manageUrlFor } from '../../src/data/support.js';

export function onRequest({ request }) {
  const target = manageUrlFor() ?? new URL('/support', request.url).toString();

  return new Response(null, {
    status: 302,
    headers: {
      Location: target,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

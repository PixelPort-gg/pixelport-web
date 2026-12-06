// Create the Stripe objects behind /support, once per Stripe mode (sandbox, then live):
// a product, a monthly price and a Payment Link for each tier, plus the customer portal.
//
//   STRIPE_SECRET_KEY=sk_test_... node scripts/stripe-support-setup.mjs
//
// It prints the links to paste into src/data/support.js, which is also where the tier
// ids, names and prices come from. Running it again creates nothing that already
// exists: products and links are matched by their `tier` metadata and the portal by
// its `purpose` metadata. It never edits or archives an existing object, so a changed
// price or name is reported, not applied.
//
// Founder decisions, 2026-12-06, that this encodes:
//   - checkout offers an optional "Discord username" field, so Discord perks can be granted;
//   - cancelling takes effect at the end of the month already paid for;
//   - in the portal a supporter can switch tier, update their card and see invoices.
import { support } from '../src/data/support.js';

const KEY = process.env.STRIPE_SECRET_KEY;
if (!KEY) {
  console.error('stripe-support-setup: set STRIPE_SECRET_KEY (sandbox key first, live key to launch).');
  process.exit(1);
}

const PORTAL_PURPOSE = 'pixelport-support';
const THANKS = 'Thank you for supporting Pixel Port.';

async function stripe(method, path, params = []) {
  const body = new URLSearchParams(params);
  const res = await fetch(`https://api.stripe.com${path}${method === 'GET' && params.length ? `?${body}` : ''}`, {
    method,
    headers: { Authorization: `Bearer ${KEY}` },
    body: method === 'GET' ? undefined : body,
  });
  const json = await res.json();
  if (json.error) throw new Error(`${method} ${path}: ${json.error.message}`);
  return json;
}

/** Every object of a list endpoint, following Stripe's cursor. */
async function all(path, params = []) {
  const found = [];
  let after;
  do {
    const page = await stripe('GET', path, [...params, ['limit', '100'], ...(after ? [['starting_after', after]] : [])]);
    found.push(...page.data);
    after = page.has_more ? page.data.at(-1)?.id : undefined;
  } while (after);
  return found;
}

const created = [];
const warnings = [];

const products = await all('/v1/products', [['active', 'true']]);
const links = await all('/v1/payment_links', [['active', 'true']]);
const livemode = (await stripe('GET', '/v1/balance')).livemode;

const tiers = [];
for (const tier of support.tiers) {
  const cents = tier.monthlyUsd * 100;

  let product = products.find((candidate) => candidate.metadata?.tier === tier.id);
  if (!product) {
    product = await stripe('POST', '/v1/products', [
      ['name', `Pixel Port ${tier.name}`],
      ['description', 'Monthly support for Pixel Port.'],
      ['metadata[tier]', tier.id],
      ['default_price_data[currency]', 'usd'],
      ['default_price_data[unit_amount]', String(cents)],
      ['default_price_data[recurring][interval]', 'month'],
    ]);
    created.push(`product ${product.id} (${tier.id})`);
  }

  const price = await stripe('GET', `/v1/prices/${product.default_price}`);
  if (price.unit_amount !== cents || price.currency !== 'usd' || price.recurring?.interval !== 'month') {
    warnings.push(
      `${tier.id}: Stripe charges ${price.unit_amount / 100} ${price.currency} per ${price.recurring?.interval}, ` +
        `but src/data/support.js says $${tier.monthlyUsd} a month. Nothing was changed.`,
    );
  }

  let link = links.find((candidate) => candidate.metadata?.tier === tier.id);
  if (!link) {
    link = await stripe('POST', '/v1/payment_links', [
      ['line_items[0][price]', price.id],
      ['line_items[0][quantity]', '1'],
      ['metadata[tier]', tier.id],
      ['subscription_data[metadata][tier]', tier.id],
      ['custom_fields[0][key]', 'discordusername'],
      ['custom_fields[0][label][type]', 'custom'],
      ['custom_fields[0][label][custom]', 'Discord username'],
      ['custom_fields[0][type]', 'text'],
      ['custom_fields[0][optional]', 'true'],
      ['after_completion[type]', 'hosted_confirmation'],
      ['after_completion[hosted_confirmation][custom_message]', THANKS],
    ]);
    created.push(`payment link ${link.id} (${tier.id})`);
  }

  tiers.push({ id: tier.id, product: product.id, price: price.id, checkoutUrl: link.url });
}

const portals = await all('/v1/billing_portal/configurations', [['active', 'true']]);
let portal = portals.find((candidate) => candidate.metadata?.purpose === PORTAL_PURPOSE);
if (!portal) {
  portal = await stripe('POST', '/v1/billing_portal/configurations', [
    ['metadata[purpose]', PORTAL_PURPOSE],
    ['business_profile[headline]', 'Manage your Pixel Port support'],
    ['business_profile[privacy_policy_url]', 'https://pixelport.gg/privacy'],
    ['business_profile[terms_of_service_url]', 'https://pixelport.gg/terms'],
    ['default_return_url', 'https://pixelport.gg/support'],
    ['features[invoice_history][enabled]', 'true'],
    ['features[payment_method_update][enabled]', 'true'],
    ['features[subscription_cancel][enabled]', 'true'],
    ['features[subscription_cancel][mode]', 'at_period_end'],
    ['features[subscription_update][enabled]', 'true'],
    ['features[subscription_update][default_allowed_updates][0]', 'price'],
    ...tiers.flatMap((tier, index) => [
      [`features[subscription_update][products][${index}][product]`, tier.product],
      [`features[subscription_update][products][${index}][prices][0]`, tier.price],
    ]),
    ['login_page[enabled]', 'true'],
  ]);
  created.push(`customer portal ${portal.id}`);
}

console.log(`Stripe mode: ${livemode ? 'LIVE' : 'sandbox'}`);
console.log(created.length ? `Created: ${created.join(', ')}` : 'Created: nothing, everything already existed');
for (const warning of warnings) console.warn(`WARNING ${warning}`);
console.log('\nPaste into src/data/support.js:');
console.log(`  manageUrl: '${portal.login_page?.url ?? ''}',`);
for (const tier of tiers) console.log(`  ${tier.id}: checkoutUrl: '${tier.checkoutUrl}',`);
if (!livemode) console.log('\nThese are sandbox links. Do not merge them to main: the live site deploys from it.');

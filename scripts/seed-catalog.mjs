/**
 * CareBridge AfroMeals sandbox catalog seed.
 * Usage: STRIPE_SECRET_KEY=... npm run stripe:seed
 * No secret is written to disk or printed. Safe to re-run (stable product IDs + price lookup keys).
 *
 * Dish menu & INR prices adapted from EbiHealth360 African Food (https://ebihealth360.com/african-food):
 * - Creates/reuses 15 Products with USD, NGN (Nigerian Naira), and INR (Indian Rupee) Prices.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const destination = path.join(root, 'data', 'stripe-catalog.json');
const key = (process.env.STRIPE_SECRET_KEY || '').trim();
const preview = process.argv.includes('--preview');

export const spec = [
  { sku: 'starter', type: 'bundle', name: 'CareBridge AfroMeals | Comfort 7', description: '7 pre-paid African home-style caregiver meals in Chennai; illustrative bundle.', cents: 4900, ngnCents: 7500000, inrCents: 410000, meals: 7 },
  { sku: 'family', type: 'bundle', name: 'CareBridge AfroMeals | Family 14', description: '14 pre-paid African home-style caregiver meals in Chennai; illustrative bundle.', cents: 8900, ngnCents: 13800000, inrCents: 745000, meals: 14 },
  { sku: 'plus', type: 'bundle', name: 'CareBridge AfroMeals | Care Plus 14', description: '14 African home-style caregiver meals with non-medical local coordination; illustrative bundle.', cents: 10900, ngnCents: 16900000, inrCents: 910000, meals: 14 },
  { sku: 'jollof', type: 'dish', country: 'Nigeria', dietary: 'Contains Poultry', name: 'CareBridge | Jollof Rice & Grilled Chicken', description: 'Smoky tomato-pepper rice with grilled chicken thigh (Nigerian).', cents: 750, ngnCents: 750000, inrCents: 35000 },
  { sku: 'egusi', type: 'dish', country: 'Nigeria', dietary: 'Contains Poultry, Contains Nuts', name: 'CareBridge | Egusi Soup & Pounded Yam', description: 'Melon-seed stew with spinach, served with pounded yam (Nigerian).', cents: 800, ngnCents: 850000, inrCents: 40000 },
  { sku: 'suya', type: 'dish', country: 'Nigeria', dietary: 'Contains Beef, Contains Nuts', name: 'CareBridge | Suya Skewers', description: 'Grilled spiced beef skewers with yaji pepper mix (Nigerian).', cents: 650, ngnCents: 650000, inrCents: 30000 },
  { sku: 'fufu', type: 'dish', country: 'Ghana', dietary: 'Vegetarian', name: 'CareBridge | Fufu & Palm Nut Soup', description: 'Pounded cassava-plantain with rich palm nut soup (Ghanaian).', cents: 750, ngnCents: 780000, inrCents: 36000 },
  { sku: 'chapati', type: 'dish', country: 'Kenya', dietary: 'Contains Beef, Contains Gluten', name: 'CareBridge | Chapati & Beef Stew', description: 'Soft layered flatbread with slow-cooked beef stew (Kenyan).', cents: 650, ngnCents: 680000, inrCents: 32000 },
  { sku: 'injera', type: 'dish', country: 'Ethiopia', dietary: 'Contains Poultry, Contains Egg', name: 'CareBridge | Injera & Doro Wat', description: 'Sourdough flatbread with spiced chicken and egg stew (Ethiopian).', cents: 800, ngnCents: 820000, inrCents: 38000 },
  { sku: 'thieboudienne', type: 'dish', country: 'Senegal', dietary: 'Contains Fish', name: 'CareBridge | Thieboudienne', description: 'Fish and rice simmered in a rich tomato-vegetable sauce (Senegalese).', cents: 850, ngnCents: 900000, inrCents: 42000 },
  { sku: 'bunny_chow', type: 'dish', country: 'South Africa', dietary: 'Contains Beef, Contains Gluten', name: 'CareBridge | Bunny Chow', description: 'Hollowed bread loaf filled with mild curry (South African).', cents: 600, ngnCents: 600000, inrCents: 28000 },
  { sku: 'puff_puff', type: 'dish', country: 'Nigeria', dietary: 'Vegetarian, Vegan', name: 'CareBridge | Puff-Puff', description: 'Sweet, deep-fried dough balls (Nigerian snack).', cents: 300, ngnCents: 250000, inrCents: 12000 },
  { sku: 'zobo', type: 'dish', country: 'Nigeria', dietary: 'Vegetarian, Vegan', name: 'CareBridge | Zobo (Hibiscus) Drink', description: 'Chilled hibiscus drink with ginger and pineapple (Nigerian).', cents: 250, ngnCents: 200000, inrCents: 9000 },
  { sku: 'extra', type: 'addon', name: 'CareBridge | Extra Caregiver Meal', description: 'One separately ordered caregiver meal (illustrative).', cents: 700, ngnCents: 700000 },
  { sku: 'monthly', type: 'subscription', name: 'CareBridge | Monthly Family Sponsor Plan', description: 'Monthly recurring sponsor plan for 14 caregiver meals; sample recurring price.', cents: 8900, ngnCents: 13800000, meals: 14, interval: 'month' }
];

function params(obj) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== null) p.set(k, String(v));
  }
  return p;
}

async function call(method, endpoint, data) {
  const uri = 'https://api.stripe.com/v1' + endpoint;
  const response = await fetch(uri, {
    method,
    headers: {
      authorization: 'Bearer ' + key,
      ...(method === 'POST' ? { 'content-type': 'application/x-www-form-urlencoded' } : {})
    },
    ...(method === 'POST' ? { body: params(data) } : {})
  });
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 404) return null;
    throw Error(`Stripe ${response.status}: ${result?.error?.message || 'Unknown API error'}`);
  }
  return result;
}

async function ensureProduct(item) {
  const productId = 'prod_cb_afro_' + item.sku + '_v1';
  let product = await call('GET', '/products/' + encodeURIComponent(productId));
  if (!product) {
    product = await call('POST', '/products', {
      id: productId,
      name: item.name,
      description: item.description,
      shippable: true,
      'metadata[carebridge_demo]': 'true',
      'metadata[market]': 'african_medical_tourism',
      'metadata[sku]': item.sku,
      ...(item.country ? { 'metadata[cuisine_country]': item.country } : {}),
      ...(item.dietary ? { 'metadata[dietary_tags]': item.dietary } : {}),
      'metadata[verification]': 'sample_unverified',
      'metadata[fulfillment_country]': 'IN'
    });
    console.log('  Created product:', product.id);
  } else {
    console.log('  Existing product:', product.id);
  }
  if (product.livemode !== false) throw Error('Safety check failed: product is not a sandbox product');
  return product;
}

async function ensurePrice(item, product, currency, unitAmount, lookupSuffix, nicknamePrefix) {
  const lookupKey = `cb_afro_${item.sku}_${lookupSuffix}`;
  const found = await call('GET', '/prices?' + new URLSearchParams({ 'lookup_keys[0]': lookupKey, limit: '5' }));
  let price = found?.data?.find(p => p.lookup_key === lookupKey);
  if (!price) {
    price = await call('POST', '/prices', {
      product: product.id,
      currency,
      unit_amount: unitAmount,
      lookup_key: lookupKey,
      nickname: `${nicknamePrefix} · ${item.sku}`,
      ...(item.interval ? { 'recurring[interval]': item.interval } : {}),
      'metadata[carebridge_demo]': 'true',
      'metadata[sku]': item.sku,
      'metadata[currency]': currency
    });
    console.log(`  Created ${currency.toUpperCase()} price:`, price.id);
  } else {
    console.log(`  Existing ${currency.toUpperCase()} price:`, price.id);
  }
  const expectedInterval = item.interval || null;
  if (
    price.livemode !== false ||
    price.currency !== currency ||
    price.unit_amount !== unitAmount ||
    price.product !== product.id ||
    (price.recurring?.interval || null) !== expectedInterval
  ) {
    throw Error(`Existing lookup-key price (${lookupKey}) does not match catalog spec; bump version and reseed.`);
  }
  return price;
}

export async function seed() {
  if (preview) {
    console.log(JSON.stringify({
      preview: true,
      note: 'No Stripe API calls made',
      currencies: ['usd', 'ngn', 'inr'],
      menuSource: 'https://ebihealth360.com/african-food',
      spec
    }, null, 2));
    return null;
  }
  if (!key.startsWith('sk_test_') || key.includes('REPLACE_ME')) {
    throw Error('Use a new STRIPE_SECRET_KEY=sk_test_... in the environment. Live keys are refused.');
  }
  console.log('Creating or reusing sample products (USD + NGN + INR) in your selected Stripe sandbox. No payment will be charged.');
  const products = {};
  const prices = {};
  const ngnPrices = {};
  const inrPrices = {};
  for (const item of spec) {
    const p = await ensureProduct(item);
    const usdPrice = await ensurePrice(item, p, 'usd', item.cents, 'usd_v1', 'CareBridge USD');
    let ngnPrice = null;
    if (item.ngnCents) {
      ngnPrice = await ensurePrice(item, p, 'ngn', item.ngnCents, 'ngn_v1', 'CareBridge NGN');
      ngnPrices[item.sku] = ngnPrice.id;
    }
    let inrPrice = null;
    if (item.inrCents) {
      inrPrice = await ensurePrice(item, p, 'inr', item.inrCents, 'inr_v1', 'CareBridge INR');
      inrPrices[item.sku] = inrPrice.id;
    }
    products[item.sku] = {
      id: p.id,
      name: p.name,
      description: p.description,
      kind: item.type,
      country: item.country || null,
      dietary: item.dietary || null,
      cents: item.cents,
      priceId: usdPrice.id,
      ngnCents: item.ngnCents || null,
      ngnPriceId: ngnPrice?.id || null,
      inrCents: item.inrCents || null,
      inrPriceId: inrPrice?.id || null,
      meals: item.meals || null,
      interval: item.interval || null,
      verified: false
    };
    prices[item.sku] = usdPrice.id;
  }
  const out = {
    schemaVersion: 1,
    createdAt: new Date().toISOString(),
    currency: 'usd',
    currencies: ['usd', 'ngn', 'inr'],
    sandbox: true,
    sampleData: true,
    products,
    prices,
    ngnPrices,
    inrPrices,
    pricesByCurrency: { usd: prices, ngn: ngnPrices, inr: inrPrices }
  };
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination + '.tmp', JSON.stringify(out, null, 2), { mode: 0o600 });
  fs.renameSync(destination + '.tmp', destination);
  console.log(`\n✓ Saved non-secret product and Price IDs to: ${path.relative(root, destination)}`);
  console.log(`✓ Created/reused ${Object.keys(prices).length} USD + ${Object.keys(ngnPrices).length} NGN + ${Object.keys(inrPrices).length} INR Prices.`);
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  seed().catch(e => {
    console.error('Catalog setup failed:', e.message);
    process.exitCode = 1;
  });
}

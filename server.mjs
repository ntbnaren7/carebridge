import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const STATE_PATH = process.env.CAREBRIDGE_STATE_PATH || (process.env.VERCEL ? '/tmp/carebridge-state.json' : path.join(ROOT, 'data', 'state.json'));
const PORT = Number(process.env.PORT || 4242);
const SECRET = (process.env.STRIPE_SECRET_KEY || '').trim();
const WEBHOOK_SECRET = (process.env.STRIPE_WEBHOOK_SECRET || '').trim();
const TEST_MODE = SECRET.startsWith('sk_test_') && !SECRET.includes('REPLACE_ME');
const ORIGIN = (process.env.APP_URL || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : `http://localhost:${PORT}`)).replace(/\/$/, '');

if (SECRET && !TEST_MODE && !SECRET.includes('REPLACE_ME')) {
  console.error('CareBridge is sandbox-only: refusing a non-test Stripe key.');
  process.exit(1);
}

function loadCatalog() {
  try {
    const catalogPath = process.env.CAREBRIDGE_CATALOG_PATH;
    const rawCatalog = catalogPath
      ? fs.readFileSync(catalogPath, 'utf8')
      : fs.readFileSync(new URL('./data/stripe-catalog.json', import.meta.url), 'utf8');
    const c = JSON.parse(rawCatalog);
    return c.sandbox && c.schemaVersion === 1 ? c : null;
  } catch {
    return null;
  }
}

const CURRENCIES = {
  usd: { code: 'usd', symbol: '$', name: 'US Dollar', label: 'USD ($)' },
  ngn: { code: 'ngn', symbol: '₦', name: 'Nigerian Naira', label: 'NGN (₦)' },
  inr: { code: 'inr', symbol: '₹', name: 'Indian Rupee', label: 'INR (₹)' }
};

const PLANS = {
  starter: { name: 'Comfort 7', meals: 7, cents: 4900, pricesByCurrency: { usd: 4900, ngn: 7500000, inr: 410000 }, description: '7 home-style meals (sample pricing)' },
  family: { name: 'Family 14', meals: 14, cents: 8900, pricesByCurrency: { usd: 8900, ngn: 13800000, inr: 745000 }, description: '14 home-style meals (sample pricing)' },
  plus: { name: 'Care Plus 14', meals: 14, cents: 10900, pricesByCurrency: { usd: 10900, ngn: 16900000, inr: 910000 }, description: '14 meals plus family concierge coordination (sample pricing)' }
};

const COUNTER_DISHES = {
  jollof: { sku: 'jollof', country: 'Nigeria', dietary: 'Contains Poultry', name: 'Jollof Rice & Grilled Chicken', inrCents: 35000, pricesByCurrency: { usd: 750, ngn: 750000, inr: 35000 }, image: '/images/jollof.jpg', description: 'Smoky tomato-pepper rice with grilled chicken thigh.' },
  egusi: { sku: 'egusi', country: 'Nigeria', dietary: 'Contains Poultry, Contains Nuts', name: 'Egusi Soup & Pounded Yam', inrCents: 40000, pricesByCurrency: { usd: 800, ngn: 850000, inr: 40000 }, image: '/images/egusi.jpg', description: 'Melon-seed stew with spinach, served with pounded yam.' },
  suya: { sku: 'suya', country: 'Nigeria', dietary: 'Contains Beef, Contains Nuts', name: 'Suya Skewers', inrCents: 30000, pricesByCurrency: { usd: 650, ngn: 650000, inr: 30000 }, image: '/images/suya.jpg', description: 'Grilled spiced beef skewers with yaji pepper mix.' },
  fufu: { sku: 'fufu', country: 'Ghana', dietary: 'Vegetarian', name: 'Fufu & Palm Nut Soup', inrCents: 36000, pricesByCurrency: { usd: 750, ngn: 780000, inr: 36000 }, image: '/images/fufu.jpg', description: 'Pounded cassava-plantain with rich palm nut soup.' },
  chapati: { sku: 'chapati', country: 'Kenya', dietary: 'Contains Beef, Contains Gluten', name: 'Chapati & Beef Stew', inrCents: 32000, pricesByCurrency: { usd: 650, ngn: 680000, inr: 32000 }, image: '/images/chapati.jpg', description: 'Soft layered flatbread with slow-cooked beef stew.' },
  injera: { sku: 'injera', country: 'Ethiopia', dietary: 'Contains Poultry, Contains Egg', name: 'Injera & Doro Wat', inrCents: 38000, pricesByCurrency: { usd: 800, ngn: 820000, inr: 38000 }, image: '/images/injera.jpg', description: 'Sourdough flatbread with spiced chicken and egg stew.' },
  thieboudienne: { sku: 'thieboudienne', country: 'Senegal', dietary: 'Contains Fish', name: 'Thieboudienne', inrCents: 42000, pricesByCurrency: { usd: 850, ngn: 900000, inr: 42000 }, image: '/images/thieboudienne.jpg', description: 'Fish and rice simmered in a rich tomato-vegetable sauce.' },
  bunny_chow: { sku: 'bunny_chow', country: 'South Africa', dietary: 'Contains Beef, Contains Gluten', name: 'Bunny Chow', inrCents: 28000, pricesByCurrency: { usd: 600, ngn: 600000, inr: 28000 }, image: '/images/bunny_chow.jpg', description: 'Hollowed bread loaf filled with mild curry.' },
  puff_puff: { sku: 'puff_puff', country: 'Nigeria', dietary: 'Vegetarian, Vegan', name: 'Puff-Puff', inrCents: 12000, pricesByCurrency: { usd: 300, ngn: 250000, inr: 12000 }, image: '/images/puff_puff.jpg', description: 'Sweet, deep-fried dough balls.' },
  zobo: { sku: 'zobo', country: 'Nigeria', dietary: 'Vegetarian, Vegan', name: 'Zobo (Hibiscus) Drink', inrCents: 9000, pricesByCurrency: { usd: 250, ngn: 200000, inr: 9000 }, image: '/images/zobo.png', description: 'Chilled hibiscus drink with ginger and pineapple.' }
};

function resolveCurrency(raw, fallback = 'usd') {
  const c = clean(raw, 10).toLowerCase();
  return CURRENCIES[c] ? c : fallback;
}

function formatMinor(minor, currency = 'usd') {
  const sym = CURRENCIES[currency]?.symbol || '$';
  return `${sym}${(Number(minor || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const PROVIDERS = {
  Chennai: { name: 'Naija Table Chennai', area: 'Guindy / central Chennai', food: 'Nigerian home-style', verification: 'SIMULATED — no real FSSAI or identity verification' },
  Delhi: { name: 'Naija Kitchen Delhi', area: 'South Delhi', food: 'Nigerian home-style', verification: 'SIMULATED — no real FSSAI or identity verification' },
  Mumbai: { name: 'Lagos Plates Mumbai', area: 'Andheri', food: 'Nigerian home-style', verification: 'SIMULATED — no real FSSAI or identity verification' },
  Bengaluru: { name: 'Jollof House Bengaluru', area: 'Whitefield', food: 'Nigerian home-style', verification: 'SIMULATED — no real FSSAI or identity verification' },
  Hyderabad: { name: 'West Africa Meals Hyderabad', area: 'Gachibowli', food: 'West African home-style', verification: 'SIMULATED — no real FSSAI or identity verification' },
  Kolkata: { name: 'Home Taste Kolkata', area: 'Salt Lake', food: 'West African home-style', verification: 'SIMULATED — no real FSSAI or identity verification' }
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const id = (prefix) => `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
const now = () => new Date().toISOString();
const clean = (x, max = 200) => String(x || '').trim().slice(0, max);
const countryCode = x => /^[A-Z]{2}$/.test(x) && x !== 'IN';

function readState() {
  try {
    const v = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
    if (v?.orders) return v;
  } catch {}
  return { orders: [], events: [], processedEvents: [], meter: null };
}

let state = readState();

function persist() {
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  fs.writeFileSync(STATE_PATH + '.tmp', JSON.stringify(state, null, 2));
  fs.renameSync(STATE_PATH + '.tmp', STATE_PATH);
}

function logEvent(label, orderId = '', details = '', stripeEventId = '') {
  state.events.unshift({ id: id('evt'), at: now(), label, orderId, details, stripeEventId });
  state.events = state.events.slice(0, 100);
  persist();
}

function json(res, status, val) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  });
  res.end(JSON.stringify(val));
}

function err(res, status, message) {
  json(res, status, { error: message });
}

async function body(req, max = 15000) {
  const chunks = [];
  let len = 0;
  for await (const c of req) {
    len += c.length;
    if (len > max) throw Error('Payload too large');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

function form(data) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined && v !== null) p.append(k, String(v));
  }
  return p;
}

async function stripe(endpoint, params, method = 'POST') {
  if (!TEST_MODE) throw Error('Add STRIPE_SECRET_KEY=sk_test_... to enable real Stripe sandbox calls');
  const response = await fetch('https://api.stripe.com/v1' + endpoint, {
    method,
    headers: {
      authorization: `Bearer ${SECRET}`,
      ...(method === 'POST' ? { 'content-type': 'application/x-www-form-urlencoded' } : {})
    },
    ...(method === 'POST' ? { body: form(params) } : {})
  });
  const result = await response.json();
  if (!response.ok) throw Error(result?.error?.message || `Stripe HTTP ${response.status}`);
  return result;
}

function orderView(o) {
  return {
    ...o,
    currency: o.currency || 'usd',
    journey: o.journey || 'sponsor',
    payerEmail: o.payerEmail ? o.payerEmail.replace(/(.{2}).+(@.+)/, '$1***$2') : ''
  };
}

function requiresReview(o) {
  return o.mealFor === 'patient' || o.allergy === 'yes';
}

function verifyStripeSig(payload, header, secret = WEBHOOK_SECRET) {
  if (!secret || !secret.startsWith('whsec_') || !header) return false;
  const fields = Object.fromEntries(header.split(',').map(x => {
    const [k, ...v] = x.split('=');
    return [k, v.join('=')];
  }));
  const ts = Number(fields.t);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 300) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${ts}.${payload.toString('utf8')}`).digest('hex');
  const expectedBytes = Buffer.from(expected, 'hex');
  return header.split(',').some(p => p.startsWith('v1=') && (() => {
    const candidate = p.slice(3);
    if (!/^[a-f0-9]{64}$/i.test(candidate)) return false;
    return crypto.timingSafeEqual(expectedBytes, Buffer.from(candidate, 'hex'));
  })());
}

function applyPayment(o, stripeId, mode = 'checkout') {
  if (!o) return;
  if (mode === 'checkout') {
    if (o.status === 'PAID_QUEUE' || o.status === 'HUMAN_REVIEW' || o.status === 'FULFILLED') return;
    o.status = requiresReview(o) ? 'HUMAN_REVIEW' : 'PAID_QUEUE';
    o.paidAt = now();
    o.stripePaymentReference = stripeId;
    const tag = o.journey === 'counter' ? 'COUNTER ONLINE CHECKOUT' : 'OVERSEAS SPONSOR CHECKOUT';
    logEvent(
      requiresReview(o) ? `${tag} · HUMAN REVIEW` : `${tag} CONFIRMED · KITCHEN QUEUED`,
      o.id,
      `Stripe ${stripeId} (${(o.currency || 'usd').toUpperCase()})`
    );
  }
  persist();
}

async function stripeWebhook(req, res) {
  const raw = await body(req, 1024 * 1024);
  if (!verifyStripeSig(raw, req.headers['stripe-signature'])) {
    return err(res, 400, 'Invalid webhook signature or stale timestamp');
  }
  const event = JSON.parse(raw.toString());
  // Never accept live-mode events in this sandbox-only application.
  if (event.livemode !== false) return err(res, 400, 'Live-mode or malformed events are not accepted');
  if (state.processedEvents.includes(event.id)) return json(res, 200, { received: true, duplicate: true });
  const obj = event.data?.object || {};
  const o = state.orders.find(x => x.id === (obj.metadata?.order_id || obj.client_reference_id)) ||
    state.orders.find(x => x.stripeCustomerId && x.stripeCustomerId === obj.customer);
  if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
    if (!o || (obj.metadata?.flow !== 'metered' && obj.id !== o.stripeSessionId)) {
      return err(res, 400, 'Checkout session does not match an active CareBridge order');
    }
    const expectedCurrency = o.currency || 'usd';
    // A verified webhook is authoritative, but validate the amount and currency as well.
    if (o && obj.metadata?.flow !== 'metered' && (obj.amount_total !== o.cents || obj.currency !== expectedCurrency)) {
      return err(res, 400, 'Checkout amount or currency mismatch');
    }
    if (obj.metadata?.flow === 'metered') {
      if (o && obj.payment_status === 'paid') {
        o.meterSubscriptionId = obj.subscription;
        o.meterStatus = 'ACTIVE';
        logEvent('BILLING SUBSCRIPTION ACTIVE', o.id, `Stripe ${obj.subscription}`, event.id);
      }
    } else if (obj.payment_status === 'paid') {
      applyPayment(o, obj.payment_intent || obj.id);
    } else if (o) {
      o.status = 'AWAITING_SETTLEMENT';
      logEvent('CHECKOUT COMPLETE · AWAITING SETTLEMENT', o.id, '', event.id);
    }
  }
  if (event.type === 'checkout.session.async_payment_failed' && o) {
    o.status = 'PAYMENT_FAILED';
    logEvent('PAYMENT FAILED', o.id, '', event.id);
  }
  if (event.type === 'invoice.paid' && o && obj.id === o.invoiceId) {
    o.invoiceStatus = 'PAID';
    o.invoicePaidAt = now();
    logEvent('STRIPE INVOICE PAID', o.id, obj.id, event.id);
  }
  if (event.type === 'invoice.payment_failed' && o && obj.id === o.invoiceId) {
    o.invoiceStatus = 'FAILED';
    logEvent('INVOICE PAYMENT FAILED', o.id, obj.id, event.id);
  }
  if (event.type === 'customer.subscription.deleted' && o) {
    o.meterStatus = 'CANCELLED';
    logEvent('METER SUBSCRIPTION CANCELLED', o.id, obj.id, event.id);
  }
  state.processedEvents.push(event.id);
  state.processedEvents = state.processedEvents.slice(-1000);
  persist();
  json(res, 200, { received: true });
}

async function configureMeter() {
  if (state.meter?.meterId) return state.meter;
  // Optional stretch feature: REAL Stripe test objects, not merely a visual meter.
  const meter = await stripe('/billing/meters', {
    display_name: 'CareBridge extra meals',
    event_name: 'carebridge_extra_meal_delivered',
    'default_aggregation[formula]': 'sum',
    'customer_mapping[event_payload_key]': 'stripe_customer_id',
    'customer_mapping[type]': 'by_id',
    'value_settings[event_payload_key]': 'value'
  });
  const product = await stripe('/products', { name: 'CareBridge extra meal usage' });
  const metered = await stripe('/prices', {
    currency: 'usd',
    product: product.id,
    billing_scheme: 'tiered',
    tiers_mode: 'graduated',
    'tiers[0][up_to]': '10',
    'tiers[0][unit_amount]': '700',
    'tiers[1][up_to]': 'inf',
    'tiers[1][unit_amount]': '600',
    'recurring[usage_type]': 'metered',
    'recurring[interval]': 'month',
    'recurring[meter]': meter.id
  });
  const base = await stripe('/prices', {
    currency: 'usd',
    'unit_amount': '300',
    'recurring[interval]': 'month',
    'product_data[name]': 'CareBridge active care plan base fee'
  });
  state.meter = {
    meterId: meter.id,
    meterEventName: meter.event_name,
    meteredPriceId: metered.id,
    basePriceId: base.id,
    at: now()
  };
  persist();
  logEvent('STRIPE BILLING METER CREATED', '', '$7 per extra meal (1–10), $6 thereafter; $3/month base');
  return state.meter;
}

function createCounterOrder(x) {
  const dishKey = clean(x.dishKey || x.dish, 40);
  const dish = COUNTER_DISHES[dishKey];
  if (!dish) return { error: 'Choose a valid counter meal' };
  const currency = resolveCurrency(x.currency, 'inr');
  const amountMinor = dish.pricesByCurrency[currency];
  const city = clean(x.city, 40) || 'Chennai';
  if (!PROVIDERS[city]) return { error: 'Choose a valid Indian counter city' };
  const recipientName = clean(x.recipientName, 200);
  if (recipientName.length < 2) return { error: 'Please provide caregiver / walk-in name' };
  const rawEmail = clean(x.payerEmail, 200);
  if (rawEmail && !EMAIL_RE.test(rawEmail)) return { error: 'Enter a valid receipt email or leave blank' };
  const o = {
    id: id('CB'),
    createdAt: now(),
    status: 'DRAFT',
    journey: 'counter',
    currency,
    plan: dishKey,
    dishKey,
    planName: `Counter · ${dish.name}`,
    cents: amountMinor,
    meals: 1,
    payerName: recipientName,
    payerEmail: rawEmail || 'walkin-counter@carebridge-demo.invalid',
    payerCountry: 'IN',
    payerStreet: `${PROVIDERS[city].name} walk-in counter`,
    payerCity: city,
    payerPostal: '600089',
    recipientName,
    city,
    hospital: clean(x.hospital, 200) || 'Walk-in food counter',
    deliveryAddress: 'In-person counter pickup (visual POS prop; online Checkout)',
    mealFor: x.mealFor === 'patient' ? 'patient' : 'caregiver',
    allergy: x.allergy === 'yes' ? 'yes' : 'no',
    dish: dish.name,
    provider: PROVIDERS[city].name,
    reviewNote: '',
    stripeCustomerId: null,
    checkoutUrl: null,
    meterStatus: 'NOT_APPLICABLE',
    invoiceStatus: 'NOT_APPLICABLE',
    extraMealsMetered: 0
  };
  if (requiresReview(o)) {
    o.status = 'HUMAN_REVIEW';
    o.reviewNote = 'Patient food or declared allergy: a qualified human must check. No automatic clinical clearance.';
  }
  state.orders.unshift(o);
  persist();
  logEvent('COUNTER ORDER CREATED', o.id, `${o.city} • ${dish.name} (${formatMinor(amountMinor, currency)})${requiresReview(o) ? ' • safety hold' : ''}`);
  return { order: o };
}

const routes = {
  'GET /api/config': async (_, res) => {
    const catalog = loadCatalog();
    json(res, 200, {
      catalogReady: !!catalog,
      inrCatalogReady: Boolean(catalog?.inrPrices && Object.keys(catalog.inrPrices).length >= Object.keys(COUNTER_DISHES).length),
      ngnCatalogReady: Boolean(catalog?.ngnPrices && Object.keys(catalog.ngnPrices).length >= Object.keys(COUNTER_DISHES).length),
      stripeReady: TEST_MODE,
      webhookReady: WEBHOOK_SECRET.startsWith('whsec_') && !WEBHOOK_SECRET.includes('REPLACE_ME'),
      mode: TEST_MODE ? 'STRIPE SANDBOX' : 'OFFLINE SIMULATION',
      currencies: CURRENCIES,
      plans: PLANS,
      dishes: COUNTER_DISHES,
      providers: PROVIDERS,
      meterConfigured: !!state.meter,
      terminalSupportedInIndia: false
    });
  },
  'GET /api/catalog': async (_, res) => {
    const catalog = loadCatalog();
    json(res, 200, {
      mode: TEST_MODE ? 'STRIPE SANDBOX' : 'OFFLINE',
      catalogReady: !!catalog,
      inrCatalogReady: Boolean(catalog?.inrPrices && Object.keys(catalog.inrPrices).length >= Object.keys(COUNTER_DISHES).length),
      ngnCatalogReady: Boolean(catalog?.ngnPrices && Object.keys(catalog.ngnPrices).length >= Object.keys(COUNTER_DISHES).length),
      products: catalog ? Object.entries(catalog.products).map(([sku, p]) => ({ sku, image: COUNTER_DISHES[sku]?.image || null, ...p })) : []
    });
  },
  'GET /api/orders': async (_, res) => json(res, 200, {
    orders: state.orders.slice(0, 30).map(orderView),
    events: state.events.slice(0, 30)
  }),
  'POST /api/counter/orders': async (req, res) => {
    const x = JSON.parse((await body(req)).toString('utf8'));
    const created = createCounterOrder(x);
    if (created.error) return err(res, 400, created.error);
    json(res, 201, { order: orderView(created.order) });
  },
  'POST /api/orders': async (req, res) => {
    const x = JSON.parse((await body(req)).toString('utf8'));
    if (x.journey === 'counter') {
      const created = createCounterOrder(x);
      if (created.error) return err(res, 400, created.error);
      return json(res, 201, { order: orderView(created.order) });
    }
    const plan = PLANS[x.plan];
    if (!plan) return err(res, 400, 'Choose a valid meal plan');
    const currency = resolveCurrency(x.currency, 'usd');
    const amountMinor = plan.pricesByCurrency[currency];
    if (!PROVIDERS[x.city]) return err(res, 400, 'Choose a valid Indian destination');
    if (!countryCode(clean(x.payerCountry, 2).toUpperCase())) {
      return err(res, 400, 'The paying customer must be outside India (two-letter country code).');
    }
    if (!EMAIL_RE.test(clean(x.payerEmail))) return err(res, 400, 'Enter a valid sponsor email');
    for (const k of ['payerName', 'recipientName', 'hospital', 'deliveryAddress', 'payerStreet', 'payerCity', 'payerPostal']) {
      if (clean(x[k], 200).length < 2) return err(res, 400, `Please provide ${k}`);
    }
    const o = {
      id: id('CB'),
      createdAt: now(),
      status: 'DRAFT',
      journey: 'sponsor',
      currency,
      plan: x.plan,
      planName: plan.name,
      cents: amountMinor,
      meals: plan.meals,
      payerName: clean(x.payerName),
      payerEmail: clean(x.payerEmail),
      payerCountry: clean(x.payerCountry, 2).toUpperCase(),
      payerStreet: clean(x.payerStreet),
      payerCity: clean(x.payerCity),
      payerPostal: clean(x.payerPostal),
      recipientName: clean(x.recipientName),
      city: x.city,
      hospital: clean(x.hospital),
      deliveryAddress: clean(x.deliveryAddress),
      mealFor: x.mealFor === 'patient' ? 'patient' : 'caregiver',
      allergy: x.allergy === 'yes' ? 'yes' : 'no',
      dishes: Array.isArray(x.dishes) ? x.dishes.map(d => clean(d, 80)).filter(Boolean).slice(0, 10) : [],
      dish: clean(Array.isArray(x.dishes) && x.dishes.length ? x.dishes.join(', ') : x.dish, 400) || 'Jollof Rice & Grilled Chicken',
      provider: PROVIDERS[x.city].name,
      reviewNote: '',
      stripeCustomerId: null,
      checkoutUrl: null,
      meterStatus: 'NOT_STARTED',
      invoiceStatus: 'NONE',
      extraMealsMetered: 0
    };
    if (requiresReview(o)) {
      o.status = 'HUMAN_REVIEW';
      o.reviewNote = 'Patient food or declared allergy: a qualified human must check. No automatic clinical clearance.';
    }
    state.orders.unshift(o);
    persist();
    logEvent('SPONSOR ORDER CREATED', o.id, `${o.payerCountry} → ${o.city} • ${plan.name} (${formatMinor(amountMinor, currency)})${requiresReview(o) ? ' • safety hold' : ''}`);
    json(res, 201, { order: orderView(o) });
  },
  'POST /api/checkout': async (req, res) => {
    const x = JSON.parse((await body(req)).toString('utf8'));
    const o = state.orders.find(o => o.id === x.orderId);
    if (!o) return err(res, 404, 'Order not found');
    if (requiresReview(o)) {
      return err(res, 409, 'Safety hold: only caregiver orders with no declared allergies can proceed. Operator may convert to caregiver-only; patient meals require clinical assessment.');
    }
    if (!['DRAFT', 'PAYMENT_FAILED', 'CHECKOUT_CREATED'].includes(o.status)) return err(res, 409, 'Order already submitted');
    if (!TEST_MODE) return err(res, 409, 'Sandbox key missing. Use offline simulation instead, or configure Stripe.');

    const catalog = loadCatalog();
    const orderCurrency = o.currency || 'usd';
    const lookupPrice = (sku) =>
      catalog?.pricesByCurrency?.[orderCurrency]?.[sku] ||
      (orderCurrency === 'inr' ? catalog?.inrPrices?.[sku] : null) ||
      (orderCurrency === 'ngn' ? catalog?.ngnPrices?.[sku] : null) ||
      (orderCurrency === 'usd' ? catalog?.prices?.[sku] : null);

    if (o.journey === 'counter') {
      const priceId = lookupPrice(o.dishKey);
      if (!priceId) return err(res, 409, `Run npm run stripe:seed first so counter checkout uses a ${orderCurrency.toUpperCase()} Stripe Price.`);
      const session = await stripe('/checkout/sessions', {
        mode: 'payment',
        ...(o.payerEmail && !o.payerEmail.endsWith('.invalid') ? { customer_email: o.payerEmail } : {}),
        'client_reference_id': o.id,
        'metadata[order_id]': o.id,
        'metadata[flow]': 'counter',
        'metadata[journey]': 'counter',
        'metadata[dish]': o.dishKey,
        'metadata[currency]': orderCurrency,
        'payment_intent_data[description]': `CareBridge Chennai counter online Checkout (${o.dish}) - ${o.id}`,
        'payment_intent_data[metadata][order_id]': o.id,
        'line_items[0][price]': priceId,
        'line_items[0][quantity]': '1',
        success_url: `${ORIGIN}/?return=checkout&journey=counter&order=${encodeURIComponent(o.id)}`,
        cancel_url: `${ORIGIN}/?return=cancel&journey=counter&order=${encodeURIComponent(o.id)}`
      });
      o.status = 'CHECKOUT_CREATED';
      o.stripeSessionId = session.id;
      o.checkoutUrl = session.url;
      persist();
      logEvent('COUNTER ONLINE CHECKOUT CREATED', o.id, `${session.id} · ${orderCurrency.toUpperCase()} (card-not-present web Checkout)`);
      return json(res, 200, { url: session.url });
    }

    const planPriceId = lookupPrice(o.plan);
    if (!planPriceId) {
      return err(res, 409, `Run npm run stripe:seed first so checkout uses a ${orderCurrency.toUpperCase()} Stripe Product Catalog Price.`);
    }
    const customer = o.stripeCustomerId ? { id: o.stripeCustomerId } : await stripe('/customers', {
      name: o.payerName,
      email: o.payerEmail,
      'address[line1]': o.payerStreet,
      'address[city]': o.payerCity,
      'address[country]': o.payerCountry,
      'address[postal_code]': o.payerPostal,
      description: `CareBridge family sponsor (${o.payerCountry}); local delivery ${o.city}, India`
    });
    o.stripeCustomerId = customer.id;
    const session = await stripe('/checkout/sessions', {
      mode: 'payment',
      customer: customer.id,
      'client_reference_id': o.id,
      'metadata[order_id]': o.id,
      'metadata[flow]': 'bundle',
      'metadata[journey]': 'sponsor',
      'metadata[currency]': orderCurrency,
      'payment_intent_data[description]': `CareBridge ${o.planName} for caregiver in ${o.city}, India - ${o.id}`,
      'payment_intent_data[metadata][order_id]': o.id,
      'line_items[0][price]': planPriceId,
      'line_items[0][quantity]': '1',
      billing_address_collection: 'required',
      'shipping_address_collection[allowed_countries][0]': 'IN',
      success_url: `${ORIGIN}/?return=checkout&journey=sponsor&order=${encodeURIComponent(o.id)}`,
      cancel_url: `${ORIGIN}/?return=cancel&journey=sponsor&order=${encodeURIComponent(o.id)}`
    });
    o.status = 'CHECKOUT_CREATED';
    o.stripeSessionId = session.id;
    o.checkoutUrl = session.url;
    persist();
    logEvent('STRIPE CHECKOUT CREATED', o.id, `${session.id} · ${orderCurrency.toUpperCase()}`);
    json(res, 200, { url: session.url });
  },
  'POST /api/demo/confirm': async (req, res) => {
    if (TEST_MODE) return err(res, 403, 'Offline simulator is disabled when real Stripe sandbox is configured.');
    const x = JSON.parse((await body(req)).toString('utf8'));
    const o = state.orders.find(o => o.id === x.orderId);
    if (!o) return err(res, 404, 'Order not found');
    if (requiresReview(o)) return err(res, 409, 'Safety hold; demo cannot bypass clinical restrictions');
    if (o.status !== 'DRAFT') return err(res, 409, 'Order already processed');
    applyPayment(o, 'OFFLINE_SIMULATION_NOT_A_STRIPE_CHARGE');
    logEvent('OFFLINE SIMULATED PAYMENT — NOT STRIPE', o.id, 'This is not a Stripe transaction');
    json(res, 200, { order: orderView(o), simulation: true });
  },
  'POST /api/operator/caregiver-only': async (req, res) => {
    const x = JSON.parse((await body(req)).toString('utf8'));
    const o = state.orders.find(o => o.id === x.orderId);
    if (!o) return err(res, 404, 'Order not found');
    if (o.status !== 'HUMAN_REVIEW' || o.paidAt) return err(res, 409, 'Cannot change this order');
    if (o.allergy === 'yes') {
      return err(res, 409, 'Declared allergy: cannot clear or downgrade automatically. Human must arrange a separately assessed safe option.');
    }
    if (o.mealFor !== 'patient') return err(res, 409, 'Order is not a patient meal');
    // The human DOES NOT clear a clinical diet; sponsor must confirm caregiver-only use.
    o.mealFor = 'caregiver';
    o.status = 'DRAFT';
    o.reviewNote = 'Caregiver-only order confirmed by operator. Do not supply patient meals on this order.';
    persist();
    logEvent('HUMAN HANDOFF · CAREGIVER-ONLY', o.id, 'No clinical authorization given');
    json(res, 200, { order: orderView(o) });
  },
  'POST /api/operator/delivered': async (req, res) => {
    const x = JSON.parse((await body(req)).toString('utf8'));
    const o = state.orders.find(o => o.id === x.orderId);
    if (!o) return err(res, 404, 'Order not found');
    if (!o.paidAt || requiresReview(o)) return err(res, 409, 'Only paid, safety-cleared caregiver orders can be fulfilled');
    o.delivered = (o.delivered || 0) + 1;
    if (o.delivered >= o.meals) o.status = 'FULFILLED';
    persist();
    logEvent('SUPPLIER CONFIRMED DELIVERY', o.id, `${o.delivered} of ${o.meals} meals`);
    json(res, 200, { order: orderView(o) });
  },
  'POST /api/operator/invoice': async (req, res) => {
    const x = JSON.parse((await body(req)).toString('utf8'));
    const o = state.orders.find(o => o.id === x.orderId);
    if (!o) return err(res, 404, 'Order not found');
    if (o.journey === 'counter') return err(res, 409, 'Extra-meal USD invoices apply to overseas sponsor accounts.');
    if (!o.paidAt) return err(res, 409, 'First complete the paid meal bundle');
    if (!TEST_MODE) return err(res, 409, 'Real Stripe sandbox required for invoices');
    if (o.invoiceStatus === 'OPEN') return json(res, 200, { url: o.invoiceUrl, invoiceId: o.invoiceId });
    await stripe('/invoiceitems', {
      customer: o.stripeCustomerId,
      currency: 'usd',
      amount: 700,
      description: `CareBridge additional caregiver meal in ${o.city} — order ${o.id}`
    });
    let invoice = await stripe('/invoices', {
      customer: o.stripeCustomerId,
      currency: 'usd',
      collection_method: 'send_invoice',
      days_until_due: 7,
      pending_invoice_items_behavior: 'include',
      auto_advance: 'false',
      'metadata[order_id]': o.id,
      description: `CareBridge extra meal — ${o.id}`
    });
    invoice = await stripe(`/invoices/${invoice.id}/finalize`, {});
    o.invoiceId = invoice.id;
    o.invoiceUrl = invoice.hosted_invoice_url;
    o.invoiceStatus = 'OPEN';
    persist();
    logEvent('STRIPE INVOICE READY', o.id, invoice.id);
    json(res, 200, { url: invoice.hosted_invoice_url, invoiceId: invoice.id });
  },
  'POST /api/operator/start-meter': async (req, res) => {
    const x = JSON.parse((await body(req)).toString('utf8'));
    const o = state.orders.find(o => o.id === x.orderId);
    if (!o) return err(res, 404, 'Order not found');
    if (o.journey === 'counter') return err(res, 409, 'Metered sponsor subscriptions apply to overseas sponsor accounts.');
    if (!TEST_MODE || !o.paidAt || !o.stripeCustomerId) return err(res, 409, 'Needs a paid real Stripe sandbox order');
    if (o.meterStatus === 'ACTIVE') return err(res, 409, 'Meter subscription already active');
    const meter = await configureMeter();
    const session = await stripe('/checkout/sessions', {
      mode: 'subscription',
      customer: o.stripeCustomerId,
      'client_reference_id': o.id,
      'metadata[order_id]': o.id,
      'metadata[flow]': 'metered',
      'line_items[0][price]': meter.basePriceId,
      'line_items[0][quantity]': '1',
      'line_items[1][price]': meter.meteredPriceId,
      success_url: `${ORIGIN}/?return=meter&order=${encodeURIComponent(o.id)}`,
      cancel_url: `${ORIGIN}/?return=cancel&order=${encodeURIComponent(o.id)}`
    });
    o.meterStatus = 'CHECKOUT_CREATED';
    persist();
    logEvent('METERED SUBSCRIPTION CHECKOUT', o.id, session.id);
    json(res, 200, { url: session.url });
  },
  'POST /api/operator/log-extra': async (req, res) => {
    const x = JSON.parse((await body(req)).toString('utf8'));
    const o = state.orders.find(o => o.id === x.orderId);
    if (!o) return err(res, 404, 'Order not found');
    if (o.meterStatus !== 'ACTIVE' || !state.meter) return err(res, 409, 'Start and pay for a metered subscription first');
    if (requiresReview(o)) return err(res, 409, 'Patient/allergy order needs clinical review');
    const next = (o.extraMealsMetered || 0) + 1;
    // Idempotency identifier ties a Stripe meter event to one extra meal for one order.
    const metric = await stripe('/billing/meter_events', {
      event_name: state.meter.meterEventName,
      'payload[stripe_customer_id]': o.stripeCustomerId,
      'payload[value]': '1',
      identifier: `${o.id}-extra-${next}`
    });
    o.extraMealsMetered = next;
    persist();
    logEvent('STRIPE METER EVENT RECORDED', o.id, `Extra meal #${next} • ${metric.identifier}`);
    json(res, 200, { order: orderView(o), metric: metric.identifier });
  }
};

async function handle(req, res) {
  try {
    const u = new URL(req.url, ORIGIN);
    if (req.method === 'POST' && u.pathname === '/api/stripe-webhook') return await stripeWebhook(req, res);
    const key = `${req.method} ${u.pathname}`;
    if (routes[key]) return await routes[key](req, res);
    if (u.pathname.startsWith('/api/')) return err(res, 404, 'Endpoint not found');
    if (req.method !== 'GET') return err(res, 405, 'Method not allowed');
    const requested = u.pathname === '/' ? 'index.html' : u.pathname.replace(/^\//, '');
    const target = path.resolve(PUBLIC, requested);
    if (!target.startsWith(PUBLIC + path.sep) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
      return err(res, 404, 'Not found');
    }
    const ext = path.extname(target).toLowerCase();
    const types = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.webp': 'image/webp'
    };
    res.writeHead(200, {
      'content-type': types[ext] || 'application/octet-stream',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff'
    });
    fs.createReadStream(target).pipe(res);
  } catch (e) {
    console.error('request error', e.message);
    err(res, 500, e.message?.slice(0, 220) || 'Unexpected error');
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  http.createServer(handle).listen(PORT, '0.0.0.0', () => {
    const catalog = loadCatalog();
    console.log(`CareBridge AfroMeals: http://localhost:${PORT}`);
    console.log(TEST_MODE ? 'REAL Stripe SANDBOX integration enabled' : 'OFFLINE MODE — Stripe test card payments not available');
    console.log(WEBHOOK_SECRET?.startsWith('whsec_') ? 'Webhook signing configured' : 'Webhook signing not configured');
    console.log(catalog ? `Stripe Product Catalog connected (${Object.keys(catalog.inrPrices || {}).length} INR counter prices)` : 'No saved Stripe Catalog: run npm run stripe:seed');
  });
}

function resetStateForTest(nextState = { orders: [], events: [], processedEvents: [], meter: null }) {
  state = nextState;
}

function attachTestSession(orderId, sessionId) {
  const o = state.orders.find(x => x.id === orderId);
  if (o) {
    o.status = 'CHECKOUT_CREATED';
    o.stripeSessionId = sessionId;
    persist();
  }
}

export default handle;
export { handle, verifyStripeSig, PLANS, COUNTER_DISHES, requiresReview, TEST_MODE, resetStateForTest, attachTestSession };

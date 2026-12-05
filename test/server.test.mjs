import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TEST_WEBHOOK_SECRET = 'whsec_test_carebridge_secret_123456';
const TEMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'carebridge-test-'));
process.env.CAREBRIDGE_STATE_PATH = path.join(TEMP_DIR, 'state.json');
process.env.STRIPE_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;

const {
  handle,
  verifyStripeSig,
  PLANS,
  COUNTER_DISHES,
  resetStateForTest,
  attachTestSession
} = await import('../server.mjs');

function request(server, route, method = 'GET', body = null, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const raw = typeof body === 'string' ? body : (body ? JSON.stringify(body) : '');
    const req = http.request({
      port: server.address().port,
      path: route,
      method,
      headers: {
        'content-type': 'application/json',
        ...(raw ? { 'content-length': Buffer.byteLength(raw) } : {}),
        ...extraHeaders
      }
    }, res => {
      let str = '';
      res.on('data', x => str += x);
      res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(str) }));
    });
    req.on('error', reject);
    req.end(raw);
  });
}

function signWebhookPayload(payloadStr, secret = TEST_WEBHOOK_SECRET) {
  const ts = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac('sha256', secret).update(`${ts}.${payloadStr}`).digest('hex');
  return `t=${ts},v1=${sig}`;
}

const validSponsor = {
  plan: 'starter',
  city: 'Chennai',
  payerName: 'Ade Okafor',
  payerEmail: 'ade@example.com',
  payerCountry: 'NG',
  payerStreet: '14 Bode Thomas Street, Surulere',
  payerCity: 'Lagos',
  payerPostal: '100001',
  recipientName: 'Ngozi Okafor',
  hospital: 'MIOT International',
  deliveryAddress: 'Sample serviced apartment, Manapakkam',
  mealFor: 'caregiver',
  allergy: 'no',
  dish: 'Jollof Rice & Grilled Chicken'
};

test('Scenario 1: offline Nigeria -> Chennai sponsor order creates and fulfills without pretending Stripe was charged', async () => {
  resetStateForTest();
  const s = http.createServer(handle).listen(0);
  await new Promise(r => s.once('listening', r));
  try {
    let res = await request(s, '/api/config');
    assert.equal(res.status, 200);
    assert.equal(res.json.stripeReady, false);
    assert.equal(res.json.terminalSupportedInIndia, false);
    assert.equal(res.json.dishes.jollof.inrCents, 35000);

    res = await request(s, '/api/orders', 'POST', validSponsor);
    assert.equal(res.status, 201);
    assert.equal(res.json.order.status, 'DRAFT');
    assert.equal(res.json.order.journey, 'sponsor');
    assert.equal(res.json.order.currency, 'usd');
    const id = res.json.order.id;

    const paid = await request(s, '/api/demo/confirm', 'POST', { orderId: id });
    assert.equal(paid.status, 200);
    assert.equal(paid.json.simulation, true);
    assert.equal(paid.json.order.status, 'PAID_QUEUE');
    assert.match(paid.json.order.stripePaymentReference, /OFFLINE_SIMULATION/);

    const delivered = await request(s, '/api/operator/delivered', 'POST', { orderId: id });
    assert.equal(delivered.status, 200);
    assert.equal(delivered.json.order.delivered, 1);

    const invoice = await request(s, '/api/operator/invoice', 'POST', { orderId: id });
    assert.equal(invoice.status, 409);
  } finally {
    s.close();
  }
});

test('Scenario 2: offline Chennai counter INR order feeds the same kitchen queue and blocks sponsor-only invoice endpoint', async () => {
  resetStateForTest();
  const s = http.createServer(handle).listen(0);
  await new Promise(r => s.once('listening', r));
  try {
    const created = await request(s, '/api/counter/orders', 'POST', {
      dishKey: 'jollof',
      recipientName: 'Ngozi Okafor',
      city: 'Chennai',
      mealFor: 'caregiver',
      allergy: 'no'
    });
    assert.equal(created.status, 201);
    assert.equal(created.json.order.journey, 'counter');
    assert.equal(created.json.order.currency, 'inr');
    assert.equal(created.json.order.cents, COUNTER_DISHES.jollof.inrCents);
    assert.equal(created.json.order.status, 'DRAFT');

    const orderId = created.json.order.id;
    const paid = await request(s, '/api/demo/confirm', 'POST', { orderId });
    assert.equal(paid.status, 200);
    assert.equal(paid.json.order.status, 'PAID_QUEUE');

    const delivered = await request(s, '/api/operator/delivered', 'POST', { orderId });
    assert.equal(delivered.status, 200);
    assert.equal(delivered.json.order.status, 'FULFILLED');

    const invoice = await request(s, '/api/operator/invoice', 'POST', { orderId });
    assert.equal(invoice.status, 409);
  } finally {
    s.close();
  }
});

test('Safety hold: patient/allergy orders (sponsor and counter) cannot pay before human action', async () => {
  resetStateForTest();
  const s = http.createServer(handle).listen(0);
  await new Promise(r => s.once('listening', r));
  try {
    const r = await request(s, '/api/orders', 'POST', { ...validSponsor, mealFor: 'patient', allergy: 'no' });
    assert.equal(r.json.order.status, 'HUMAN_REVIEW');
    const orderId = r.json.order.id;

    const blocked = await request(s, '/api/demo/confirm', 'POST', { orderId });
    assert.equal(blocked.status, 409);

    const changed = await request(s, '/api/operator/caregiver-only', 'POST', { orderId });
    assert.equal(changed.status, 200);
    assert.equal(changed.json.order.mealFor, 'caregiver');
    assert.match(changed.json.order.reviewNote, /Do not supply patient meals/i);

    const counterAllergy = await request(s, '/api/counter/orders', 'POST', {
      dishKey: 'egusi',
      recipientName: 'Ngozi Okafor',
      city: 'Chennai',
      mealFor: 'patient',
      allergy: 'yes'
    });
    assert.equal(counterAllergy.status, 201);
    assert.equal(counterAllergy.json.order.status, 'HUMAN_REVIEW');

    const refused = await request(s, '/api/operator/caregiver-only', 'POST', { orderId: counterAllergy.json.order.id });
    assert.equal(refused.status, 409);
  } finally {
    s.close();
  }
});

test('Webhook signature verifier and dual-currency Checkout confirmation reject invalid payloads and confirm signed USD + INR sessions', async () => {
  resetStateForTest();
  assert.equal(verifyStripeSig(Buffer.from('{}'), 't=1,v1=abcd'), false);
  assert.equal(PLANS.starter.cents, 4900);

  const s = http.createServer(handle).listen(0);
  await new Promise(r => s.once('listening', r));
  try {
    const sponsorRes = await request(s, '/api/orders', 'POST', validSponsor);
    const sponsorId = sponsorRes.json.order.id;
    attachTestSession(sponsorId, 'cs_test_sponsor_usd_1');

    const counterRes = await request(s, '/api/counter/orders', 'POST', {
      dishKey: 'egusi',
      recipientName: 'Ngozi Okafor',
      city: 'Chennai',
      mealFor: 'caregiver',
      allergy: 'no'
    });
    const counterId = counterRes.json.order.id;
    attachTestSession(counterId, 'cs_test_counter_inr_1');

    // Currency mismatch must be rejected even with a valid signature
    const badCurrencyEvent = JSON.stringify({
      id: 'evt_bad_currency',
      livemode: false,
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_counter_inr_1',
          client_reference_id: counterId,
          metadata: { order_id: counterId, flow: 'counter' },
          amount_total: COUNTER_DISHES.egusi.inrCents,
          currency: 'usd',
          payment_status: 'paid'
        }
      }
    });
    const badRes = await request(s, '/api/stripe-webhook', 'POST', badCurrencyEvent, {
      'stripe-signature': signWebhookPayload(badCurrencyEvent)
    });
    assert.equal(badRes.status, 400);

    // Valid signed USD sponsor webhook confirms PAID_QUEUE
    const usdEvent = JSON.stringify({
      id: 'evt_ok_usd_1',
      livemode: false,
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_sponsor_usd_1',
          client_reference_id: sponsorId,
          metadata: { order_id: sponsorId, flow: 'bundle' },
          amount_total: 4900,
          currency: 'usd',
          payment_status: 'paid',
          payment_intent: 'pi_test_usd_1'
        }
      }
    });
    const okUsd = await request(s, '/api/stripe-webhook', 'POST', usdEvent, {
      'stripe-signature': signWebhookPayload(usdEvent)
    });
    assert.equal(okUsd.status, 200);

    // Valid signed INR counter webhook confirms PAID_QUEUE in the same kitchen queue
    const inrEvent = JSON.stringify({
      id: 'evt_ok_inr_1',
      livemode: false,
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_counter_inr_1',
          client_reference_id: counterId,
          metadata: { order_id: counterId, flow: 'counter' },
          amount_total: COUNTER_DISHES.egusi.inrCents,
          currency: 'inr',
          payment_status: 'paid',
          payment_intent: 'pi_test_inr_1'
        }
      }
    });
    const okInr = await request(s, '/api/stripe-webhook', 'POST', inrEvent, {
      'stripe-signature': signWebhookPayload(inrEvent)
    });
    assert.equal(okInr.status, 200);

    // Valid signed NGN sponsor order + webhook confirms PAID_QUEUE
    const ngnSponsorRes = await request(s, '/api/orders', 'POST', { ...validSponsor, currency: 'ngn' });
    assert.equal(ngnSponsorRes.status, 201);
    assert.equal(ngnSponsorRes.json.order.currency, 'ngn');
    assert.equal(ngnSponsorRes.json.order.cents, PLANS.starter.pricesByCurrency.ngn);
    const ngnSponsorId = ngnSponsorRes.json.order.id;
    attachTestSession(ngnSponsorId, 'cs_test_sponsor_ngn_1');

    const ngnEvent = JSON.stringify({
      id: 'evt_ok_ngn_1',
      livemode: false,
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_sponsor_ngn_1',
          client_reference_id: ngnSponsorId,
          metadata: { order_id: ngnSponsorId, flow: 'bundle' },
          amount_total: PLANS.starter.pricesByCurrency.ngn,
          currency: 'ngn',
          payment_status: 'paid',
          payment_intent: 'pi_test_ngn_1'
        }
      }
    });
    const okNgn = await request(s, '/api/stripe-webhook', 'POST', ngnEvent, {
      'stripe-signature': signWebhookPayload(ngnEvent)
    });
    assert.equal(okNgn.status, 200);

    const queue = await request(s, '/api/orders');
    const ordersById = Object.fromEntries(queue.json.orders.map(o => [o.id, o]));
    assert.equal(ordersById[sponsorId].status, 'PAID_QUEUE');
    assert.equal(ordersById[counterId].status, 'PAID_QUEUE');
    assert.equal(ordersById[ngnSponsorId].status, 'PAID_QUEUE');
  } finally {
    s.close();
  }
});

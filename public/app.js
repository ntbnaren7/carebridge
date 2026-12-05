const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

let CONFIG = {};
let LATEST_ORDER = null;
let LATEST_COUNTER_ORDER = null;
let ACTIVE_VIEW = 'sponsor';
let SPONSOR_CURRENCY = 'usd';
let COUNTER_CURRENCY = 'inr';
let SPONSOR_FILTER = 'All';
let COUNTER_FILTER = 'All';
const SELECTED_SPONSOR_SKUS = new Set(['jollof']);
let SELECTED_COUNTER_SKU = 'jollof';

const CURR_META = {
  usd: { symbol: '$', label: 'USD ($)', code: 'USD' },
  ngn: { symbol: '₦', label: 'NGN (₦)', code: 'NGN' },
  inr: { symbol: '₹', label: 'INR (₹)', code: 'INR' }
};

const formatMoney = (minor, currency = 'usd') => {
  const m = CURR_META[currency] || CURR_META.usd;
  const num = Number(minor || 0) / 100;
  return `${m.symbol}${num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const stamp = ts => new Date(ts).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' });
const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function toast(text, error = false) {
  const n = $('#notice');
  n.textContent = text;
  n.className = 'notice show' + (error ? ' error' : '');
  clearTimeout(window.__toast);
  window.__toast = setTimeout(() => { n.className = 'notice'; }, 6000);
}

async function api(url, data) {
  const r = await fetch(url, {
    method: data ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json' },
    ...(data ? { body: JSON.stringify(data) } : {})
  });
  const j = await r.json();
  if (!r.ok) throw Error(j.error || `Request failed (${r.status})`);
  return j;
}

async function perform(url, data) {
  try {
    const out = await api(url, data);
    await refresh();
    return out;
  } catch (e) {
    toast(e.message, true);
    throw e;
  }
}

function dishPrice(dish, currency) {
  return dish?.pricesByCurrency?.[currency] ?? dish?.inrCents ?? 0;
}

function planPrice(plan, currency) {
  return plan?.pricesByCurrency?.[currency] ?? plan?.cents ?? 0;
}

function filterDishes(entries, filter) {
  if (filter === 'All') return entries;
  if (filter === 'Vegetarian') return entries.filter(([, d]) => /vegetarian|vegan/i.test(d.dietary || ''));
  return entries.filter(([, d]) => d.country === filter);
}

function buildFilterBar(targetId, activeFilter, onSelect) {
  const bar = $(targetId);
  if (!bar) return;
  const entries = Object.entries(CONFIG.dishes || {});
  const countries = [...new Set(entries.map(([, d]) => d.country).filter(Boolean))];
  const filters = ['All', ...countries, 'Vegetarian'];
  bar.replaceChildren();
  for (const f of filters) {
    const count = filterDishes(entries, f).length;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'filter-pill' + (activeFilter === f ? ' active' : '');
    btn.textContent = f === 'All' ? `All (${count})` : `${f} (${count})`;
    btn.onclick = () => onSelect(f);
    bar.appendChild(btn);
  }
}

function syncCurrencyButtons() {
  const headerCurr = ACTIVE_VIEW === 'counter' ? COUNTER_CURRENCY : SPONSOR_CURRENCY;
  $$('#header-currency .curr-btn').forEach(b => b.classList.toggle('active', b.dataset.curr === headerCurr));
  $$('#sponsor-currency-bar .curr-btn').forEach(b => b.classList.toggle('active', b.dataset.curr === SPONSOR_CURRENCY));
  $$('#counter-currency-bar .curr-btn').forEach(b => b.classList.toggle('active', b.dataset.curr === COUNTER_CURRENCY));
  if ($('#sponsor-currency-input')) $('#sponsor-currency-input').value = SPONSOR_CURRENCY;
  if ($('#counter-currency-input')) $('#counter-currency-input').value = COUNTER_CURRENCY;
  if ($('#sponsor-curr-label')) $('#sponsor-curr-label').textContent = CURR_META[SPONSOR_CURRENCY].label;
}

function setSponsorCurrency(curr) {
  if (!CURR_META[curr]) return;
  SPONSOR_CURRENCY = curr;
  syncCurrencyButtons();
  renderSponsorGallery();
  updateSponsorTotals();
}

function setCounterCurrency(curr) {
  if (!CURR_META[curr]) return;
  COUNTER_CURRENCY = curr;
  syncCurrencyButtons();
  renderCounterDishes();
}

$$('#header-currency .curr-btn').forEach(b => b.addEventListener('click', () => {
  if (ACTIVE_VIEW === 'counter') setCounterCurrency(b.dataset.curr);
  else setSponsorCurrency(b.dataset.curr);
}));
$$('#sponsor-currency-bar .curr-btn').forEach(b => b.addEventListener('click', () => setSponsorCurrency(b.dataset.curr)));
$$('#counter-currency-bar .curr-btn').forEach(b => b.addEventListener('click', () => setCounterCurrency(b.dataset.curr)));

function showView(view) {
  ACTIVE_VIEW = view;
  $$('.view').forEach(v => v.classList.toggle('hidden', v.id !== 'view-' + view));
  $$('.nav').forEach(v => v.classList.toggle('active', v.dataset.view === view));
  $('#crumb-label').textContent = {
    sponsor: 'Sponsor experience',
    counter: 'Chennai food counter / POS',
    ops: 'Operations & handoff',
    billing: 'Stripe money flow',
    catalog: 'Stripe product catalog'
  }[view] || 'Workspace';
  syncCurrencyButtons();
  if (view === 'catalog') renderCatalog();
  else if (view !== 'sponsor' && view !== 'counter') refresh();
}

$$('.nav').forEach(n => n.addEventListener('click', () => showView(n.dataset.view)));
$('#refresh-ops').onclick = () => refresh();

function providerUpdate() {
  const name = $('#city').value, p = CONFIG.providers?.[name];
  if (!p) return;
  $('#provider-name').textContent = p.name;
  $('#provider-details').textContent = p.area + ' · ' + p.food;
}
$('#city').addEventListener('change', providerUpdate);

function updateSafety() {
  const risk = $('#mealFor').value === 'patient' || $('#allergy').value === 'yes';
  $('#safety-banner').classList.toggle('danger', risk);
  $('#safety-banner').innerHTML = risk
    ? '<b>Human handoff required</b><span>Orders intended for patients or involving an allergy must stop for appropriate review. Operators can only switch the request to caregiver-only; they cannot clear a clinical diet.</span>'
    : '<b>Safety first</b><span>Patient meals and allergy concerns trigger a human review. The app never approves a clinical diet.</span>';
}
$('#mealFor').addEventListener('change', updateSafety);
$('#allergy').addEventListener('change', updateSafety);

function selectedSponsorDishes() {
  return [...SELECTED_SPONSOR_SKUS].map(sku => CONFIG.dishes?.[sku]).filter(Boolean);
}

function renderSelectedDishesBar() {
  const bar = $('#sponsor-selected-bar');
  if (!bar) return;
  const picked = selectedSponsorDishes();
  $('#sponsor-dish-input').value = picked.map(d => d.name).join(', ');
  bar.replaceChildren();
  const label = document.createElement('span');
  label.className = 'selected-bar-label';
  label.textContent = `${picked.length} ${picked.length === 1 ? 'dish' : 'dishes'} selected for package:`;
  bar.appendChild(label);
  for (const d of picked) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'selected-chip';
    chip.title = 'Click to remove';
    chip.innerHTML = `${esc(d.name)} <span>✕</span>`;
    chip.onclick = () => {
      if (SELECTED_SPONSOR_SKUS.size <= 1) {
        toast('Keep at least one dish selected for the meal package.');
        return;
      }
      SELECTED_SPONSOR_SKUS.delete(d.sku);
      renderSponsorGallery();
      updateSponsorTotals();
    };
    bar.appendChild(chip);
  }
}

function renderSponsorGallery() {
  buildFilterBar('#sponsor-filters', SPONSOR_FILTER, (f) => {
    SPONSOR_FILTER = f;
    renderSponsorGallery();
  });
  const grid = $('#sponsor-food-gallery');
  if (!grid) return;
  const entries = filterDishes(Object.entries(CONFIG.dishes || {}), SPONSOR_FILTER);
  grid.replaceChildren();
  for (const [sku, d] of entries) {
    const selected = SELECTED_SPONSOR_SKUS.has(sku);
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'food-card' + (selected ? ' selected' : '');
    card.setAttribute('aria-pressed', String(selected));
    card.innerHTML = `
      <div class="food-photo-wrap">
        <img src="${esc(d.image)}" alt="${esc(d.name)}" loading="lazy"/>
        <span class="food-country-badge">${esc(d.country)}</span>
        <span class="food-price-badge">${formatMoney(dishPrice(d, SPONSOR_CURRENCY), SPONSOR_CURRENCY)}</span>
      </div>
      <div class="food-card-body">
        <b>${esc(d.name)}</b>
        <small>${esc(d.description)}</small>
        <div class="food-card-foot">
          <span class="dish-diet">${esc(d.dietary)}</span>
          <span class="${selected ? 'picked-badge' : 'pick-hint'}">${selected ? '✓ Selected' : '+ Add'}</span>
        </div>
      </div>
    `;
    card.onclick = () => {
      if (SELECTED_SPONSOR_SKUS.has(sku)) {
        if (SELECTED_SPONSOR_SKUS.size <= 1) {
          toast('Keep at least one dish selected for the meal package.');
          return;
        }
        SELECTED_SPONSOR_SKUS.delete(sku);
      } else {
        SELECTED_SPONSOR_SKUS.add(sku);
      }
      renderSponsorGallery();
      updateSponsorTotals();
    };
    grid.appendChild(card);
  }
  renderSelectedDishesBar();
}

function updateSponsorTotals() {
  $$('#plans .plan').forEach(n => n.classList.toggle('selected', n.querySelector('input').checked));
  for (const key of ['starter', 'family', 'plus']) {
    const p = CONFIG.plans?.[key];
    const el = document.querySelector(`[data-plan-price="${key}"]`);
    if (p && el) el.textContent = formatMoney(planPrice(p, SPONSOR_CURRENCY), SPONSOR_CURRENCY);
  }
  const activePlanKey = $('input[name="plan"]:checked')?.value || 'starter';
  const activePlan = CONFIG.plans?.[activePlanKey];
  const picked = selectedSponsorDishes();
  if (activePlan) {
    $('#total').textContent = formatMoney(planPrice(activePlan, SPONSOR_CURRENCY), SPONSOR_CURRENCY);
    const dishSummary = picked.length > 1 ? `${picked.length} dishes selected` : (picked[0]?.name || 'African meal');
    $('#total-caption').textContent = `${activePlan.name} · ${dishSummary} · ${CURR_META[SPONSOR_CURRENCY].code} Checkout`;
  }
}
$('#plans').addEventListener('change', updateSponsorTotals);

async function createOrder(e) {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.currentTarget).entries());
  const picked = selectedSponsorDishes();
  data.journey = 'sponsor';
  data.currency = SPONSOR_CURRENCY;
  data.dishes = picked.map(d => d.name);
  data.dish = data.dishes.join(', ');
  try {
    const response = await perform('/api/orders', data);
    LATEST_ORDER = response.order;
    showResult(LATEST_ORDER);
    toast(LATEST_ORDER.status === 'HUMAN_REVIEW'
      ? 'Order flagged for human handoff. No payment permitted yet.'
      : `Sponsor order created (${CURR_META[LATEST_ORDER.currency].code}) — ready for Stripe Checkout`);
  } catch {}
}
$('#order-form').addEventListener('submit', createOrder);

function showResult(o) {
  if (!o || o.journey === 'counter') return;
  LATEST_ORDER = o;
  $('#order-result').classList.remove('hidden');
  $('#order-status').textContent = o.status;
  $('#order-details').innerHTML = `<strong>${esc(o.id)}</strong> · ${esc(o.planName)} · ${formatMoney(o.cents, o.currency)} (${esc((o.currency || 'usd').toUpperCase())})<br/>Sponsor: ${esc(o.payerName)} (${esc(o.payerCountry)}) → ${esc(o.recipientName)} in ${esc(o.city)}<br/><strong>Dish preference:</strong> ${esc(o.dish)} · <strong>Provider:</strong> ${esc(o.provider)} <span style="font-size:10px;color:#a87535">(sample, unverified)</span>`;
  const actions = $('#result-actions');
  actions.replaceChildren();
  const makeBtn = (label, cl, fn) => {
    const b = document.createElement('button');
    b.className = 'btn ' + cl;
    b.textContent = label;
    b.onclick = fn;
    actions.appendChild(b);
  };
  if (o.status === 'HUMAN_REVIEW') makeBtn('View human handoff →', 'warn', () => showView('ops'));
  if (['DRAFT', 'CHECKOUT_CREATED', 'PAYMENT_FAILED'].includes(o.status)) {
    makeBtn(CONFIG.stripeReady ? `Pay ${formatMoney(o.cents, o.currency)} with Stripe test card →` : 'Simulate offline payment →', 'primary', async () => {
      try {
        if (CONFIG.stripeReady) {
          const d = await perform('/api/checkout', { orderId: o.id });
          location.href = d.url;
        } else {
          await perform('/api/demo/confirm', { orderId: o.id });
          toast('OFFLINE SIMULATION ONLY — no Stripe card charged.');
        }
      } catch {}
    });
  }
  if (o.paidAt) makeBtn('View fulfillment →', 'subtle', () => showView('ops'));
}

// --- SCENARIO 2: CHENNAI COUNTER / POS ---
function renderCounterDishes() {
  buildFilterBar('#counter-filters', COUNTER_FILTER, (f) => {
    COUNTER_FILTER = f;
    renderCounterDishes();
  });
  const container = $('#counter-dishes');
  const entries = filterDishes(Object.entries(CONFIG.dishes || {}), COUNTER_FILTER);
  container.replaceChildren();
  if (!entries.length) {
    container.innerHTML = '<div class="empty">No dishes match this filter.</div>';
    return;
  }
  for (const [sku, d] of entries) {
    const label = document.createElement('label');
    label.className = 'dish-card' + (sku === SELECTED_COUNTER_SKU ? ' selected' : '');
    label.innerHTML = `
      <input type="radio" name="dishKey" value="${esc(sku)}" ${sku === SELECTED_COUNTER_SKU ? 'checked' : ''}/>
      <img class="dish-thumb" src="${esc(d.image)}" alt="${esc(d.name)}" loading="lazy"/>
      <div class="dish-top">
        <span class="dish-country">${esc(d.country || 'African')}</span>
        <strong>${formatMoney(dishPrice(d, COUNTER_CURRENCY), COUNTER_CURRENCY)}</strong>
      </div>
      <b>${esc(d.name)}</b>
      <small>${esc(d.description)}</small>
      <span class="dish-diet">${esc(d.dietary || 'Sample dish')}</span>
    `;
    container.appendChild(label);
  }
  updateCounterSelection();
}

function updateCounterSelection() {
  $$('.dish-card').forEach(card => {
    const radio = card.querySelector('input');
    card.classList.toggle('selected', radio.checked);
    if (radio.checked) SELECTED_COUNTER_SKU = radio.value;
  });
  const dish = CONFIG.dishes?.[SELECTED_COUNTER_SKU];
  if (dish) {
    const price = dishPrice(dish, COUNTER_CURRENCY);
    $('#counter-total').textContent = formatMoney(price, COUNTER_CURRENCY);
    $('#counter-selected-label').textContent = `${dish.name} · ${dish.country} · ${CURR_META[COUNTER_CURRENCY].code} counter Checkout`;
    if (!LATEST_COUNTER_ORDER || LATEST_COUNTER_ORDER.paidAt) {
      $('#pos-amount').textContent = formatMoney(price, COUNTER_CURRENCY);
      $('#pos-dish').textContent = dish.name;
      if ($('#pos-thumb') && dish.image) {
        $('#pos-thumb').src = dish.image;
        $('#pos-thumb').alt = dish.name;
      }
    }
  }
  updateCounterSafety();
}

function updateCounterSafety() {
  const dish = CONFIG.dishes?.[SELECTED_COUNTER_SKU];
  const risk = $('#counter-mealFor').value === 'patient' || $('#counter-allergy').value === 'yes';
  $('#counter-safety-banner').classList.toggle('danger', risk);
  const dietaryInfo = dish?.dietary ? `Dietary tags: ${dish.dietary}. ` : '';
  $('#counter-allergen-note').textContent = risk
    ? `${dietaryInfo}Patient or allergy orders are placed on HUMAN_REVIEW and blocked from counter payment until cleared.`
    : `${dietaryInfo}Check allergens before serving. Patient meals or declared allergies stop for human review.`;
}

$('#counter-dishes').addEventListener('change', updateCounterSelection);
$('#counter-mealFor').addEventListener('change', updateCounterSafety);
$('#counter-allergy').addEventListener('change', updateCounterSafety);
$('#counter-city').addEventListener('change', () => {
  const city = $('#counter-city').value;
  const p = CONFIG.providers?.[city];
  if (p && !LATEST_COUNTER_ORDER) $('#pos-merchant').textContent = p.name;
});

function findDishByName(name) {
  const first = String(name || '').split(',')[0].trim();
  return Object.values(CONFIG.dishes || {}).find(d => d.name === name || d.name === first);
}

function updatePosDisplay(o) {
  if (!o) return;
  LATEST_COUNTER_ORDER = o;
  $('#pos-merchant').textContent = o.provider || 'Naija Table Chennai';
  $('#pos-amount').textContent = formatMoney(o.cents, o.currency);
  $('#pos-dish').textContent = o.dish;
  const orderDish = CONFIG.dishes?.[o.dishKey] || findDishByName(o.dish);
  if ($('#pos-thumb') && orderDish?.image) {
    $('#pos-thumb').src = orderDish.image;
    $('#pos-thumb').alt = o.dish;
  }
  $('#pos-order-id').textContent = `Order: ${o.id} · ${(o.currency || 'inr').toUpperCase()} · ${o.status}`;

  const chargeBtn = $('#btn-counter-checkout');
  const postActions = $('#counter-post-actions');
  const handoffBtn = $('#btn-counter-handoff');

  postActions.classList.remove('hidden');
  handoffBtn.classList.toggle('hidden', o.status !== 'HUMAN_REVIEW');

  if (o.status === 'HUMAN_REVIEW') {
    $('#pos-status').textContent = 'SAFETY HOLD · Human review required';
    chargeBtn.disabled = true;
    chargeBtn.textContent = 'Blocked by safety hold';
  } else if (o.paidAt) {
    $('#pos-status').textContent = o.stripePaymentReference?.includes('OFFLINE')
      ? 'OFFLINE SIMULATION RECORDED (NOT STRIPE)'
      : 'PAID VIA STRIPE ONLINE CHECKOUT · QUEUED';
    chargeBtn.disabled = true;
    chargeBtn.textContent = 'Order paid ✓';
  } else {
    $('#pos-status').textContent = o.status === 'CHECKOUT_CREATED'
      ? 'CHECKOUT LINK READY · Awaiting webhook'
      : 'READY ON SCREEN · Tap is visual prop only';
    chargeBtn.disabled = false;
    chargeBtn.textContent = CONFIG.stripeReady
      ? `Charge ${formatMoney(o.cents, o.currency)} with Stripe Checkout →`
      : 'Simulate offline counter payment →';
  }
}

$('#counter-form').addEventListener('submit', async e => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.currentTarget).entries());
  data.dishKey = SELECTED_COUNTER_SKU;
  data.currency = COUNTER_CURRENCY;
  try {
    const response = await perform('/api/counter/orders', data);
    updatePosDisplay(response.order);
    toast(response.order.status === 'HUMAN_REVIEW'
      ? 'Counter order held for human safety review.'
      : `Counter order staged (${CURR_META[response.order.currency].code}) — ready for Stripe online Checkout.`);
  } catch {}
});

$('#btn-animate-tap').addEventListener('click', () => {
  const card = $('#pos-card');
  const dev = $('#pos-device');
  card.classList.remove('tapping');
  dev.classList.remove('tapped');
  void card.offsetWidth;
  card.classList.add('tapping');
  dev.classList.add('tapped');
  $('#pos-status').textContent = 'VISUAL TAP ANIMATED (NOT A CHARGE — USE CHECKOUT)';
  toast('Visual prop tap animated. No card was charged — click "Charge with Stripe Checkout" for a real sandbox payment.');
});

$('#btn-counter-checkout').addEventListener('click', async () => {
  if (!LATEST_COUNTER_ORDER) return;
  try {
    if (CONFIG.stripeReady) {
      const d = await perform('/api/checkout', { orderId: LATEST_COUNTER_ORDER.id });
      location.href = d.url;
    } else {
      const res = await perform('/api/demo/confirm', { orderId: LATEST_COUNTER_ORDER.id });
      updatePosDisplay(res.order);
      toast('OFFLINE SIMULATION ONLY — no Stripe card charged.');
    }
  } catch {}
});

$('#btn-counter-handoff').addEventListener('click', () => showView('ops'));
$('#btn-counter-ops').addEventListener('click', () => showView('ops'));

async function refresh() {
  try {
    const d = await api('/api/orders');
    renderOps(d.orders);
    renderEvents(d.events);
    if (LATEST_ORDER) {
      const o = d.orders.find(x => x.id === LATEST_ORDER.id);
      if (o) showResult(o);
    }
    if (LATEST_COUNTER_ORDER) {
      const c = d.orders.find(x => x.id === LATEST_COUNTER_ORDER.id);
      if (c) updatePosDisplay(c);
    }
  } catch (e) {
    toast(e.message, true);
  }
}

function renderOps(orders) {
  const node = $('#order-list');
  node.replaceChildren();
  if (!orders?.length) {
    node.innerHTML = '<div class="empty">No orders yet. Create a sponsor order or Chennai counter order first.</div>';
    return;
  }
  for (const o of orders) {
    const isCounter = o.journey === 'counter';
    const currCode = (o.currency || 'usd').toUpperCase();
    const journeyBadge = isCounter ? `CHENNAI COUNTER · ${currCode} ONLINE CHECKOUT` : `OVERSEAS SPONSOR (${esc(o.payerCountry)}) → ${esc(o.city)} · ${currCode}`;
    const dishObj = CONFIG.dishes?.[o.dishKey] || findDishByName(o.dish);
    const wrap = document.createElement('div');
    wrap.className = 'order-card';
    wrap.innerHTML = `
      <div class="order-top">
        <div class="order-head-left">
          ${dishObj?.image ? `<img class="ops-thumb" src="${esc(dishObj.image)}" alt="${esc(o.dish)}" loading="lazy"/>` : ''}
          <div>
            <div class="order-id">${esc(o.id)} · ${stamp(o.createdAt)} · <span class="journey-tag ${isCounter ? 'counter' : 'sponsor'}">${journeyBadge}</span></div>
            <h3>${esc(o.recipientName)}</h3>
            <div class="order-meta">${isCounter ? `Walk-in counter · ${esc(o.city)} · ${esc(o.dish)}` : `Sponsor: ${esc(o.payerName)} (${esc(o.payerCountry)}) · ${esc(o.city)} · ${esc(o.hospital)} · ${esc(o.dish)}`}</div>
          </div>
        </div>
        <span class="status ${esc(o.status)}">${esc(o.status.replaceAll('_', ' '))}</span>
      </div>
      <div class="order-summary">
        <b>${formatMoney(o.cents, o.currency)}</b> · ${esc(o.planName)} (${esc(o.meals)} ${o.meals === 1 ? 'meal' : 'included meals'}) · Delivered: ${o.delivered || 0}${!isCounter ? ` · Metered extras: ${o.extraMealsMetered || 0}` : ''}<br/>
        Provider: ${esc(o.provider)} (fictional demo provider)
      </div>
      ${o.status === 'HUMAN_REVIEW' ? '<div class="ops-alert"><b>Safety stop:</b> ' + esc(o.reviewNote) + ' This screen cannot medically approve patient food.</div>' : ''}
      <div class="button-row"></div>
      <div class="order-meta" style="padding-top:9px">${isCounter ? `Counter online Checkout (card-not-present ${currCode}; not Stripe Terminal)` : `Invoice: ${esc(o.invoiceStatus || 'NONE')} · Billing meter: ${esc(o.meterStatus || 'NOT_STARTED')}`}</div>
    `;
    const actions = wrap.querySelector('.button-row');
    const button = (label, cls, path, goUrl = false) => {
      const b = document.createElement('button');
      b.className = 'btn ' + cls;
      b.textContent = label;
      b.onclick = async () => {
        b.disabled = true;
        try {
          const r = await perform(path, { orderId: o.id });
          if (goUrl && r.url) window.open(r.url, '_blank', 'noopener,noreferrer');
          else toast('Updated successfully');
        } catch {} finally {
          b.disabled = false;
        }
      };
      actions.appendChild(b);
    };
    if (o.status === 'HUMAN_REVIEW' && !o.paidAt && o.mealFor === 'patient' && o.allergy === 'no') {
      button('Human: restrict to caregiver-only', 'warn', '/api/operator/caregiver-only');
    }
    if (o.paidAt) {
      if ((o.delivered || 0) < o.meals) button(isCounter ? 'Confirm counter meal handed over' : 'Confirm included meal delivered', 'subtle', '/api/operator/delivered');
      if (!isCounter && CONFIG.stripeReady) {
        button(o.invoiceStatus === 'OPEN' ? 'Open extra-meal invoice' : 'Create $7 Stripe invoice', 'subtle', '/api/operator/invoice', true);
        if (o.meterStatus !== 'ACTIVE') button('Start metered plan checkout', 'subtle', '/api/operator/start-meter', true);
        if (o.meterStatus === 'ACTIVE') button('Record ONE paid extra meal (meter)', 'primary', '/api/operator/log-extra');
      }
    }
    node.appendChild(wrap);
  }
}

function renderEvents(items) {
  const n = $('#event-list');
  n.replaceChildren();
  if (!items.length) {
    n.innerHTML = '<div class="empty">No events yet.</div>';
    return;
  }
  for (const x of items) {
    const r = document.createElement('div');
    r.className = 'event';
    r.innerHTML = `<time>${stamp(x.at)}</time><div><b>${esc(x.label)}</b><small>${esc(x.orderId)} ${esc(x.details)}</small></div>`;
    n.appendChild(r);
  }
}

async function renderCatalog() {
  const node = $('#catalog-list'), status = $('#catalog-status');
  try {
    const res = await api('/api/catalog');
    status.textContent = res.catalogReady
      ? (res.ngnCatalogReady && res.inrCatalogReady ? 'USD · NGN · INR Seeded in Sandbox' : 'Partially seeded — re-run stripe:seed')
      : 'Catalog not yet seeded';
    node.replaceChildren();
    if (!res.products.length) {
      node.innerHTML = '<div class="empty">Your catalog has not been provisioned. Run <code>npm run stripe:seed</code> after configuring a test key.</div>';
      return;
    }
    for (const p of res.products) {
      const c = document.createElement('article');
      c.className = 'catalog-card';
      const priceBadges = [
        `<span class="curr-pill usd">${formatMoney(p.cents, 'usd')}${p.interval ? '/' + esc(p.interval) : ''} USD</span>`,
        p.ngnCents ? `<span class="curr-pill ngn">${formatMoney(p.ngnCents, 'ngn')}${p.interval ? '/' + esc(p.interval) : ''} NGN</span>` : '',
        p.inrCents ? `<span class="curr-pill inr">${formatMoney(p.inrCents, 'inr')} INR</span>` : ''
      ].filter(Boolean).join('');
      c.innerHTML = `
        ${p.image ? `<img class="catalog-thumb" src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy"/>` : ''}
        <small>${esc((p.kind || 'PRODUCT').toUpperCase())}${p.country ? ' · ' + esc(p.country.toUpperCase()) : ''}</small>
        <h3>${esc(p.name)}</h3>
        <p>${esc(p.description)}${p.dietary ? '<br/><span style="color:#86623b;font-size:11px">Tags: ' + esc(p.dietary) + '</span>' : ''}</p>
        <div class="catalog-prices">${priceBadges}</div>
        <div class="catalog-id">
          Product: ${esc(p.id)}<br/>
          USD: ${esc(p.priceId)}
          ${p.ngnPriceId ? '<br/>NGN: ' + esc(p.ngnPriceId) : ''}
          ${p.inrPriceId ? '<br/>INR: ' + esc(p.inrPriceId) : ''}
        </div>
        <span class="unverified">DEMO PRODUCT — SUPPLIER NOT VERIFIED</span>
      `;
      node.appendChild(c);
    }
  } catch (e) {
    toast(e.message, true);
  }
}

async function init() {
  try {
    CONFIG = await api('/api/config');
    $('#mode-label').textContent = CONFIG.mode;
    $('#mode-description').textContent = CONFIG.stripeReady
      ? (!CONFIG.catalogReady
        ? 'Seed Stripe Product Catalog first'
        : (!(CONFIG.inrCatalogReady && CONFIG.ngnCatalogReady)
          ? 'Re-seed catalog for USD/NGN/INR'
          : (CONFIG.webhookReady ? 'USD · NGN · INR + webhooks ready' : 'Add webhook signing secret')))
      : 'No payment credentials configured';
    providerUpdate();
    syncCurrencyButtons();
    renderSponsorGallery();
    updateSponsorTotals();
    renderCounterDishes();
    await refresh();
    const q = new URLSearchParams(location.search);
    if (q.get('order')) {
      const d = await api('/api/orders');
      const o = d.orders.find(x => x.id === q.get('order'));
      if (o) {
        if (o.journey === 'counter') {
          showView('counter');
          updatePosDisplay(o);
        } else {
          showResult(o);
        }
        if (q.get('return') === 'checkout') {
          toast('Returned from Stripe Checkout. Waiting for verified webhook confirmation.');
        }
        if (q.get('return') === 'meter') {
          toast('Returned from subscription Checkout. Awaiting Stripe webhook.');
        }
      }
    }
  } catch (e) {
    toast(e.message, true);
  }
}

init();
setInterval(refresh, 5000);

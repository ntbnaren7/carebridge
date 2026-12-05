# CareBridge AfroMeals · Nigeria → Chennai + Counter Checkout

This project is a **sandbox-only** Node.js application (zero npm dependencies). It demonstrates two payment journeys feeding the same kitchen operations queue.

## Before starting

**Rotate any shared `sk_test_` key** in Stripe Dashboard, then enter the replacement directly in your Mac's terminal or secure environment settings. Never place secret keys in frontend JS, HTML, Git, or screenshots.

Stripe Terminal hardware is **not supported in India**. The app's counter device is a **visual prop**, not a physical payment terminal, and clicking *Animate card tap* is not a Stripe transaction. The counter's **real sandbox payment** happens via browser-hosted Stripe Checkout (an online, card-not-present payment in INR). See `TERMINAL_LIMITS.md`.

## Start the app

Requires Node.js 20 or later.

```bash
cd carebridge_stripe_sandbox_ready
npm test
npm run stripe:preview
read -rs STRIPE_SECRET_KEY
export STRIPE_SECRET_KEY
npm run stripe:seed
export APP_URL=http://localhost:4242
npm start
```

The seed command creates/reuses:
- Three USD prepaid family meal packages (`Comfort 7` $49, `Family 14` $89, `Care Plus 14` $109), an extra-meal add-on ($7), and a monthly sponsor plan ($89/mo).
- Ten African dish Products adapted from [EbiHealth360 African Food](https://ebihealth360.com/african-food), each with a USD reference Price **and an INR one-time Price** (₹90–₹420, including `Jollof Rice & Grilled Chicken` ₹350, `Egusi Soup & Pounded Yam` ₹400, `Suya Skewers` ₹300, `Fufu & Palm Nut Soup` ₹360, `Chapati & Beef Stew` ₹320, `Injera & Doro Wat` ₹380, `Thieboudienne` ₹420, `Bunny Chow` ₹280, `Puff-Puff` ₹120, `Zobo (Hibiscus) Drink` ₹90) for the Chennai **counter online Checkout**.

## Webhooks

Install/authenticate the Stripe CLI and in a second terminal run:

```bash
stripe listen --forward-to localhost:4242/api/stripe-webhook \
  --events checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed,invoice.paid,invoice.payment_failed,customer.subscription.deleted
```

Copy the resulting `whsec_...` webhook signing secret locally and restart the app server:

```bash
export STRIPE_WEBHOOK_SECRET=whsec_YOUR_NEW_SECRET
npm start
```

The application validates the webhook signature and, for Checkout, the session ID, amount, currency (`usd` for overseas sponsor bundles, `inr` for Chennai counter dishes), and paid status before updating fulfillment. A return redirect is **not** treated as payment proof.

## Demo journey A · Nigeria → Chennai

1. Open `http://localhost:4242`, stay on **Sponsor experience**.
2. Use the fictional **Ade Okafor, Lagos, NG** defaults, caregiver **Ngozi Okafor** near **MIOT International, Chennai**.
3. Choose **Comfort 7 ($49)** and create an order.
4. Click **Pay with Stripe test card** and enter `4242 4242 4242 4242`, future expiry, and any 3-digit CVC. (A test Visa number is **not** proof that a Nigerian-issued card is supported in production.)
5. Wait for signed webhook `checkout.session.completed`. Go to **Operations & handoff** and see `PAID_QUEUE`.
6. In Operations, create an additional USD $7 invoice, pay it in test mode, and show `invoice.paid`.
7. Select `patient` or `allergy=yes` on a fresh order to demonstrate a human safety hold.

## Demo journey B · Chennai walk-in counter

1. Switch to **Chennai food counter / POS**.
2. Select **Jollof Rice & Grilled Chicken ₹350** (or any EbiHealth360 African dish), keep caregiver **Ngozi Okafor**, and create the counter order.
3. Show the countertop **visual prop** and click **Animate card tap (prop only)**—explicitly noting this animation is **not** a charge.
4. Click **Charge with Stripe online Checkout**. A real sandbox Checkout session opens for ₹350 using the INR Price in your Stripe Product Catalog.
5. Pay with the sandbox test card, return to the app, and show the signed webhook event and `PAID_QUEUE` in **Operations & handoff** alongside Journey A.
6. Explain that Checkout is an online card transaction (`card_not_present`), not a `card_present` / Stripe Terminal transaction.

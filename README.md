# CareBridge AfroMeals — Nigeria → Chennai + Counter Checkout

A runnable **Node.js (zero dependencies)** hackathon prototype demonstrating **two Stripe sandbox payment journeys** feeding one unified kitchen operations queue:

1. **Scenario 1 — Overseas Sponsor (Nigeria → Chennai, USD):** Ade in Lagos sponsors a prepaid meal package ($49 / $89 / $109) for caregiver Ngozi near MIOT International in Chennai via Stripe Checkout (`mode=payment`), with optional $7 USD extra-meal Invoicing and Billing metered subscriptions.
2. **Scenario 2 — Chennai Walk-in Food Counter (INR Online Checkout + Visual POS Prop):** Caregiver Ngozi visits the Chennai counter, picks an African meal priced in INR (menu & pricing adapted from [EbiHealth360 African Food](https://ebihealth360.com/african-food), ₹90–₹420), sees an interactive countertop POS visual prop, and pays via a real browser-hosted Stripe sandbox online Checkout session in INR.

> **Important:** Stripe Terminal hardware is **not currently available in India**. See [`TERMINAL_LIMITS.md`](./TERMINAL_LIMITS.md) and [`STRIPE_SETUP.md`](./STRIPE_SETUP.md). Never present the visual POS prop as a physical Terminal charge or sample supplier listings as verified real businesses.

## Quick start

```bash
npm test
npm run stripe:preview
export STRIPE_SECRET_KEY='sk_test_YOUR_ROTATED_SANDBOX_KEY'
npm run stripe:seed
export APP_URL='http://localhost:4242'
npm start
```

Without Stripe keys, `npm start` runs an explicit **offline simulation mode** (`OFFLINE_SIMULATION_NOT_A_STRIPE_CHARGE`) so all UI flows remain explorable.

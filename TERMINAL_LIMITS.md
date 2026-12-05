# Stripe Terminal Limitations for India

## Why CareBridge uses a visual POS prop + Stripe online Checkout

**Stripe Terminal** (Stripe's physical card-present reader product) requires both the Stripe account's business location and the Terminal reader location to be in a Stripe Terminal–supported country, generally operating in local currency.

**India is not currently a supported country for Stripe Terminal hardware.** Therefore:

1. A Stripe Terminal simulated reader in an eligible country (such as the US or UK) **cannot** be treated as proof that a physical Stripe POS card reader can operate in Chennai.
2. CareBridge's **Chennai food counter / POS** screen displays an **interactive visual prop** (`Animate card tap (prop only)`) solely to illustrate the in-person counter UX during the hackathon pitch. Tapping it does **not** invoke Stripe Terminal or charge any card.
3. The counter's **real Stripe sandbox payment** runs via **browser-hosted Stripe online Checkout (`mode=payment`, currency `inr`)**—an online (`card_not_present`) transaction using INR Prices seeded on the dish Products in Stripe's Product Catalog.
4. For production in-person card-present payments in Chennai, integrate an India-supported payment-terminal provider (or UPI / local acquiring POS partner) alongside Stripe for overseas sponsor payments, and verify merchant-of-record and cross-border compliance with qualified legal and payments advisors.

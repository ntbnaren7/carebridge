# Repository Guidelines

## Project Structure & Module Organization

- `server.mjs` serves the browser UI and handles orders, Stripe Checkout, billing, webhooks, and the shared kitchen queue. `api/index.mjs` delegates Vercel API requests to the same handler.
- `public/` contains plain HTML, CSS, and browser JavaScript. Menu photos live in `public/images/`.
- `scripts/seed-catalog.mjs` defines the Stripe sandbox catalog and writes `data/stripe-catalog.json`. Local order state defaults to `data/state.json`, which Git ignores. Automated tests are in `test/`.

## Build, Test, and Development Commands

Use Node.js 20 or later. The app has zero npm dependencies and requires no build step.

- `npm start` serves the app at `http://localhost:4242` by default. Leave `STRIPE_SECRET_KEY` unset to use offline simulation.
- `npm run dev` starts the server in Node watch mode.
- `npm test` runs all `test/*.test.mjs` files.
- `npm run stripe:preview` prints the proposed catalog without calling Stripe. `npm run stripe:seed` creates or reuses sandbox catalog entries and updates the local catalog using a Stripe test key.

## Coding Style & Naming Conventions

Follow the existing JavaScript style with two-space indentation, single quotes, semicolons, and camelCase function and variable names. Use ES modules for Node code and retain lowercase catalog SKUs such as `bunny_chow`. Keep prices in integer minor units and synchronize menu or pricing changes between `server.mjs` and the seed specification. No lint or format script is configured.

## Testing Guidelines

Use `node:test` and `node:assert/strict`. Name test files `*.test.mjs` and describe the expected behavior in test titles. Follow `test/server.test.mjs` for HTTP tests with temporary state and locally signed webhook fixtures. Exercise both order journeys when changing shared payment or fulfillment logic. No coverage threshold is configured.

## Commit & Pull Request Guidelines

This checkout has no Git history to infer a commit convention. Use short, imperative commit subjects. In pull requests, summarize the affected flows, list verification commands and results, link any relevant issue, and include screenshots for visible UI changes.

## Sandbox Configuration

See `STRIPE_SETUP.md` for sandbox credentials and webhook forwarding. Keep secrets and runtime state out of commits. Label the counter POS animation as a visual prop and identify Stripe Checkout as the online payment step.

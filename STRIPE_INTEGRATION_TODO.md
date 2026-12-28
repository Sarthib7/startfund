# Stripe integration: live status and operations

New subscriptions go through Stripe's hosted Checkout. Plan changes, cards, invoices and cancelling go through Stripe's customer portal.

## Status

**Live and verified.** Production on `main` (`630785c`) uses Stripe live mode:

- Stripe business verification is complete (`charges_enabled=true`, `payouts_enabled=true`; #189 closed) and payouts are enabled.
- Live products and monthly prices exist for Startfund Pro (9 USD) and Startfund Premium (19 USD), along with the production webhook endpoint and the customer portal configuration.
- The live flow was verified end to end: new account registration and sign-in email, Pro 9 USD checkout, receipt email, customer portal, cancellation, 9 USD refund and refund email; the account returned to Free.
- The live portal configuration has the Terms of Service, Privacy Policy and Refund Policy URLs set to the live site pages (`/terms`, `/privacy`, `/refund-policy`).
- Test mode is disabled in production: `BILLING_TEST_EMAILS` is removed, so only live Stripe runs unless the variable is explicitly restored.

## Environment variables

Values live in Vercel production, not in code. [lib/billing.ts](lib/billing.ts) has no placeholder values. Variable names are listed in [.env.example](.env.example):

| Variable | Production value |
| --- | --- |
| `STRIPE_SECRET_KEY` | Live secret key |
| `STRIPE_WEBHOOK_SECRET` | Signing secret for the production webhook endpoint `/api/billing/webhook` |
| `STRIPE_PRICE_ID` | Live monthly 9 USD Pro price |
| `STRIPE_PREMIUM_PRICE_ID` | Live monthly 19 USD Premium price |
| `STRIPE_PORTAL_CONFIGURATION_ID` | Live customer portal configuration (optional; without it Stripe uses the account's default portal setup) |

Test and live IDs are different. Never mix a test key with live prices or a live key with test prices. Sandbox keys belong only in `STRIPE_TEST_*` variables or a local `.env.local`.

## Configured parameters

All of these are in the `checkout.sessions.create` call in [lib/billing.ts](lib/billing.ts).

| Parameter | Value |
| --- | --- |
| `ui_mode` | `hosted_page` |
| `billing_address_collection` | `auto` |
| `phone_number_collection` | `{enabled: false}` |
| `automatic_tax` | `{enabled: false}` |
| `allow_promotion_codes` | `false` |
| `payment_method_collection` | `always` |
| `submit_type` | `auto` |
| `integration_identifier` | `hosted_web_0001` |
| `origin_context` | `web` |

Kept as they were: `mode` (`subscription`), `customer`, `client_reference_id`, `line_items`, `metadata`, `success_url`, `cancel_url` and the idempotency key. Removed: none.

## Customer portal

"Manage billing" opens the portal's home page. "Switch to Premium" and "Switch to Pro" open the portal on the confirmation of that one change (`flow_data.type` is `subscription_update_confirm`). The browser only sends the plan name. The server picks the price and finds the subscription.

If Stripe refuses the change, for example because switching isn't allowed in the portal setup, the person lands on the portal's home page instead. The server log then has a `billing_switch_refused` line.

[scripts/stripe-setup.mjs](scripts/stripe-setup.mjs) creates or updates the portal setup from [scripts/stripe-portal.mjs](scripts/stripe-portal.mjs) (found by the metadata `startfund_billing: portal`):

| Setting | Value |
| --- | --- |
| Switch plans | Between the monthly Pro and Premium prices |
| Price difference (`proration_behavior`) | `always_invoice`: an upgrade is invoiced right away for the rest of the month, a downgrade becomes credit for later invoices |
| Cancel | At the end of the paid period |
| Invoices | Shown |
| Payment method | Can be changed |

The live portal configuration also has the legal URLs set for Terms of Service, Privacy Policy and Refund Policy. Keep those pointed at the live pages if legal URLs change.

## Payments ready check

Live payments are on. Before opening Checkout the server still asks Stripe directly (`stripe.accounts.retrieveCurrent()`, the `charges_enabled` field) and caches the answer in memory: a few minutes once it says yes, half a minute once it says no, so one hiccup doesn't nag Stripe on every request. Test mode always counts as ready, and a failed lookup also counts as ready, so a Stripe outage never blocks a real customer.

If Stripe ever reports `charges_enabled=false`, `GET /api/billing/status` carries `paymentsReady:false`. The pricing page then shows a disabled "Payments open soon" button and the line "Paid plans open soon. Your free plan keeps working." instead of a red error. `POST .../checkout` and the agent/API checkout answer with the friendly 503 above and create nothing in Stripe. People who already have a paid plan can still open "Manage billing".

## Test mode in a live deployment

Test mode is off in production unless `BILLING_TEST_EMAILS` is explicitly restored. A live deployment can let a few verified accounts rehearse with Stripe's test keys, without opening test payments to everyone, by setting these alongside the live variables:

| Variable | What it is |
| --- | --- |
| `STRIPE_TEST_SECRET_KEY` | A sandbox secret key. Must start with `sk_test_` or `rk_test_`, otherwise it is ignored. |
| `STRIPE_TEST_WEBHOOK_SECRET` | The sandbox webhook's signing secret |
| `STRIPE_TEST_PRICE_ID` | Sandbox Pro price |
| `STRIPE_TEST_PREMIUM_PRICE_ID` | Sandbox Premium price |
| `STRIPE_TEST_PORTAL_CONFIGURATION` | Sandbox portal setup, optional |
| `BILLING_TEST_EMAILS` | Comma-separated emails allowed to use the sandbox |

An account only gets the test config when its email is both verified and on the list. For that account, status, checkout, confirm, portal, restore, the agent path and the plan shown everywhere all use the sandbox, and the pricing page shows a "Test mode. No real money moves." notice with Stripe test-card guidance. Everyone else is unaffected, and a test-mode checkout can never grant an unlisted account a paid plan, because the database already keeps test and live plans in separate rows. The webhook accepts an event signed with either secret, but only once its `livemode` flag agrees with the secret that verified it.

To rehearse: set the `STRIPE_TEST_*` variables and a `BILLING_TEST_EMAILS` list in Vercel, redeploy, run the rehearsal with the listed account, then remove `BILLING_TEST_EMAILS` and redeploy. Keep production on live mode the rest of the time.

## What people see when it fails

The texts are in [lib/billing-errors.ts](lib/billing-errors.ts). Stripe's own message only goes to the server log (`billing_browser_error` or `billing_agent_error`).

| Cause | Status | Text |
| --- | --- | --- |
| Key, price or site address missing or wrong | 503 | Payments aren't set up on this site yet. |
| No portal setup in the Stripe account | 503 | Stripe's billing page isn't set up for this site yet. |
| Stripe reports the business isn't enabled | 503 | Payments aren't switched on yet. Stripe is still verifying our business. |
| Stripe can't be reached | 503 | We can't reach Stripe right now. Try again in a few minutes. |
| Anything else | 502 | Something went wrong with billing. Try again in a few minutes. |

Checkout and portal errors also say "Nothing was charged", because no money can move before Stripe's page opens. Confirming a finished checkout never says it.

## Test it locally

You need Node.js, the [Stripe CLI](https://docs.stripe.com/stripe-cli) and the packages from `npm install`. The `stripe` package is already a dependency.

1. Run `stripe login` and choose a sandbox, not the live account.
2. In that sandbox, create two products, Startfund Pro (9 USD per month) and Startfund Premium (19 USD per month). Copy both price IDs.
3. Run `stripe listen --forward-to localhost:3100/api/billing/webhook` and copy the signing secret.
4. Put the four variables in `.env.local`. Git ignores this file.
5. Run `npm run dev`, open `http://localhost:3100/pricing`, sign in and pick a plan. Use `localhost` or a name ending in `.localhost`, because billing accepts plain HTTP only on your own machine.
6. Save the customer portal settings once in the sandbox and allow switching between both prices. Then use "Switch to Premium" and check that the plan changes.

Use Stripe's [test card list](https://docs.stripe.com/testing#cards) for sandbox payments, including the standard successful test card, the authentication-required card and the declined card. Don't put sandbox keys in the live `STRIPE_*` variables. Test mode in production uses separate `STRIPE_TEST_*` variables and only activates for verified accounts listed in `BILLING_TEST_EMAILS`.

## How it works

1. The user picks a plan on [the pricing page](<app/(workspace)/pricing/page.tsx>) or the landing page. Signed-out visitors sign in first and then go straight to Stripe with the plan they picked.
2. `POST /api/billing/checkout` checks the account and the price, then creates the Checkout Session.
3. The user pays on Stripe's page and returns to `/pricing/success`.
4. Stripe calls `/api/billing/webhook`. The signed event, not the return page, turns the plan on; the success page shows the confetti and thank-you dialog only after the subscription is confirmed.
5. Subscribers switch plan with the button on the other plan, and cancel or change their card through Manage billing. Both open Stripe's customer portal, and the webhook sets the plan from the subscription's price.

The MCP tool `create_checkout` uses the same call.

| File | Purpose |
| --- | --- |
| [lib/billing.ts](lib/billing.ts) | Checkout, portal and webhook |
| [lib/billing-errors.ts](lib/billing-errors.ts) | What went wrong, in plain words |
| [app/pricing/billing-request.ts](app/pricing/billing-request.ts) | The call behind every billing button |
| [lib/billing-state.ts](lib/billing-state.ts) | Which account has which plan |
| [scripts/stripe-setup.mjs](scripts/stripe-setup.mjs) | Creates products, prices, the webhook and the portal setup for a deployed HTTPS site |
| [scripts/stripe-portal.mjs](scripts/stripe-portal.mjs) | Creates or updates the marked portal configuration |
| [tests/billing.test.ts](tests/billing.test.ts) | Tests |

## Remaining operational decisions

- Confirm that upgrades should be charged right away (`always_invoice`) and downgrades credited on later invoices.
- Decide on tax before sales grow. Automatic tax is off.
- Rotate the sandbox key used during setup.
- Have counsel review the legal wording; keep the portal legal URLs aligned with the live pages.
- If Stripe ever disables charges (for example during a compliance review), the pricing page switches to "Payments open soon" automatically; nothing needs to be deployed.

Help: [Stripe support](https://support.stripe.com) and the [Stripe MCP server](https://docs.stripe.com/mcp).

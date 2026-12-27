# Stripe integration: what is left to do

The hosted Checkout already existed. This change only set parameters on that one call. Nothing was removed, and the price, customer, metadata and return URLs are the ones Startfund already used.

**Not tested against Stripe yet.** Types and unit tests pass, but the unit tests use a stand-in for Stripe. The first real test needs a sandbox (steps 1 to 5 below).

## Values to Replace

[lib/billing.ts](lib/billing.ts) has no placeholder values. The values to set are environment variables, listed in [.env.example](.env.example):

| Field | Current Value | What to Set |
| --- | --- | --- |
| `STRIPE_SECRET_KEY` | not set locally | The sandbox secret key (`sk_test_...`). Production keeps its own live key. |
| `STRIPE_WEBHOOK_SECRET` | not set locally | The `whsec_...` value that `stripe listen` prints. A deployed site uses the secret of its own webhook endpoint. |
| `STRIPE_PRICE_ID` | not set locally | The ID of the monthly 9 USD Pro price in the same sandbox |
| `STRIPE_PREMIUM_PRICE_ID` | not set locally | The ID of the monthly 19 USD Premium price in the same sandbox |

Sandbox and live IDs are different. Never mix a sandbox key with live prices.

## Configured Parameters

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

## Test it locally

You need Node.js, the [Stripe CLI](https://docs.stripe.com/stripe-cli) and the packages from `npm install`. The `stripe` package is already a dependency.

1. Run `stripe login` and choose a sandbox, not the live account.
2. In that sandbox, create two products, Startfund Pro (9 USD per month) and Startfund Premium (19 USD per month). Copy both price IDs.
3. Run `stripe listen --forward-to localhost:3100/api/billing/webhook` and copy the `whsec_...` value.
4. Put the four variables in `.env.local`. Git ignores this file.
5. Run `npm run dev`, open `http://localhost:3100/pricing`, sign in and pick a plan. Use `localhost`, because billing accepts plain HTTP only there.

Test cards, with any future date and any CVC:

| Card | Result |
| --- | --- |
| `4242 4242 4242 4242` | Payment succeeds |
| `4000 0025 0000 3155` | Asks for authentication |
| `4000 0000 0000 9995` | Declined, insufficient funds |

Don't put sandbox keys on the production site. Anyone could then get a paid plan with a test card.

## How it works

1. The user picks a plan on [the pricing page](<app/(workspace)/pricing/page.tsx>) or the landing page. Signed-out visitors sign in first and then go straight to Stripe with the plan they picked.
2. `POST /api/billing/checkout` checks the account and the price, then creates the Checkout Session.
3. The user pays on Stripe's page and returns to `/pricing/success`.
4. Stripe calls `/api/billing/webhook`. The signed event, not the return page, turns the plan on.
5. Subscribers change or cancel their plan through Manage billing, which opens Stripe's customer portal.

The MCP tool `create_checkout` uses the same call.

| File | Purpose |
| --- | --- |
| [lib/billing.ts](lib/billing.ts) | Checkout, portal and webhook |
| [lib/billing-state.ts](lib/billing-state.ts) | Which account has which plan |
| [scripts/stripe-setup.mjs](scripts/stripe-setup.mjs) | Creates products, prices and the webhook for a deployed HTTPS site |
| [tests/billing.test.ts](tests/billing.test.ts) | Tests |

This change added no new code files.

## Next steps

- Finish Stripe's business verification. Live Checkout stays blocked until then.
- Switch on the customer portal in the sandbox and in the live account. Allow customers to switch plans there and add both prices, because "Switch to Premium" opens the portal.
- Decide on tax before the first live sale. Automatic tax is off.
- Pay once with a real card after verification, check that the plan turns on, then cancel and refund it.

Help: [Stripe support](https://support.stripe.com) and the [Stripe MCP server](https://docs.stripe.com/mcp).

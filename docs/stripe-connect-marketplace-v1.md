# Stripe Connect marketplace v1 — implementation and launch gate

## Implemented in this branch

- New checkout model: `connect_separate_charges_transfers_v1`. The platform PaymentIntent charges the full booking amount; it does not immediately transfer funds to providers or partners.
- Share snapshot at booking creation:
  - Provider: 80%.
  - QR partner: 5% when a valid partner referral is attributed.
  - FiiViu: 15% with a partner, otherwise 20%.
- Stripe processing fees remain FiiViu's cost and are recorded separately; they are not deducted from provider or partner shares.
- Provider onboarding uses a Romanian company Express connected account.
- QR partner onboarding supports `individual` and `company` connected-account business types.
- Provider confirms the activity after its scheduled date/time. Only completed, undisputed allocations enter monthly payout processing. This is currently a provider self-confirmation; customer confirmation, attendance QR scanning, evidence upload and an admin dispute workflow are not yet implemented.
- Monthly payout runner creates idempotent transfers from the original charge. Missing/unverified recipients remain unpaid and are retried in later monthly runs.
- Partial refunds are allocated proportionally to provider, partner and FiiViu shares. If a recipient has already been paid, the corresponding transfer is reversed proportionally.
- Disputes hold future payouts. A won dispute can restore payout eligibility; a lost dispute remains held and the platform bears the Stripe dispute debit.
- Legacy `legacy_connect` and `fiiviu_fee_20_direct_80` bookings retain their historical model.

## Safety controls

- New checkout, onboarding, status-sync and payout code rejects non-`sk_test_` Stripe keys.
- Monthly payout cron: `0 5 1 * *`; legacy settlement cron remains separate.
- No production migration was applied and no production deployment was run in this branch.
- The Workers Build command is `npx wrangler preview`, not `wrangler deploy`. The preview currently has no active URL and no DB/R2/Email bindings.
- Production deploy workflow now performs read-only checks for migration 028 tables and blocks deployment while legacy 20/80 and 14-day legal wording remains.

## Isolated preview deployment

A manual-only deployment workflow is available at `.github/workflows/deploy-connect-preview.yml`. It deploys only the dedicated Worker profile `getlocalis-connect-preview` to its `workers.dev` hostname; it does not configure a custom route and does not deploy the production Worker.

Before running it, add these repository Actions secrets using a dedicated Cloudflare API token scoped to Worker deployment and a separate Stripe test-mode webhook endpoint:

- `CLOUDFLARE_CONNECT_PREVIEW_API_TOKEN`
- `CLOUDFLARE_CONNECT_PREVIEW_ACCOUNT_ID`
- `FIIVIU_CONNECT_PREVIEW_STRIPE_SECRET_KEY` (must start with `sk_test_`)
- `FIIVIU_CONNECT_PREVIEW_STRIPE_WEBHOOK_SECRET` (must start with `whsec_`)

The workflow fails closed if any secret is missing or the Stripe key/webhook secret has the wrong prefix. It deploys the isolated D1/R2 bindings from `wrangler.connect-preview.jsonc`; it does not add the production `fiiviu.ro` route, production D1/R2 bindings, production email binding, or scheduled payout cron. The test Worker remains isolated from production. Configure the Stripe test webhook destination to `https://getlocalis-connect-preview.nasti8311.workers.dev/api/stripe/webhook` and subscribe only to the event types handled by this implementation.

## Required before any production rollout

1. Apply migration `028_stripe_connect_marketplace_v1.sql` to a dedicated preview database first; verify the exact production D1 schema before applying it to production.
2. Configure a separate preview D1 binding and preview-only R2 bucket. Do not bind preview to production D1 or production R2.
3. Configure the preview Stripe secret using the Freekick Sandbox test key through Cloudflare secrets; never commit a Stripe key into this repository.
4. Run end-to-end test payments for both 80/20 and 80/5/15 allocations; verify webhook retries, duplicate events, failed transfers, monthly reruns and reconciliation.
5. Test full and partial refunds both before and after transfers, including transfer reversals and rounding to the cent.
6. Test dispute creation, won and lost outcomes; verify the platform balance impact in Stripe test mode.
7. Update and version the customer terms, provider agreement, affiliate agreement, cancellation/refund policy and privacy disclosures. Existing legal pages still describe the legacy 20/80 checkout and the 14-day affiliate hold.
8. Obtain Romanian legal/accounting review for PSD2/commercial-agent structure, consumer disclosures, DAC7, VAT, supplier invoicing and RO e-Factura. Do not treat this implementation as a legal opinion.
9. Build and test customer/provider invoice generation, credit notes, VAT handling, RO e-Factura and DAC7 reporting; none of these are implemented by this branch.
10. Add an admin reconciliation interface for payout batches, transfer failures, refunds, reversals, disputes and missing recipient onboarding.
11. Review all production D1 and Stripe settings, reconcile legacy bookings, then explicitly authorize any production migration and deployment.

## Known product-policy point requiring written confirmation

For a customer cancellation less than 24 hours before the activity, the current code does not automatically refund the full-value charge and marks the allocation cancelled/held (so neither provider nor QR partner is paid automatically). This avoids releasing funds for a cancelled activity, but the commercial allocation of late-cancellation proceeds must be expressly defined in the customer and provider contracts before launch.

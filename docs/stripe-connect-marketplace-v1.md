# Stripe Connect marketplace v1 — implementation and launch gate

## Implemented in this branch

- New checkout model: `connect_separate_charges_transfers_v1`. The platform PaymentIntent charges the full booking amount; it does not immediately transfer funds to providers or partners.
- Share snapshot at booking creation:
  - Provider: 80%.
  - QR partner: 5% when a valid partner referral is attributed.
  - FiiViu: 15% with a partner, otherwise 20%.
- Stripe processing fees remain FiiViu's cost and are recorded separately; they are not deducted from provider or partner shares.
- New provider and QR-partner onboarding creates Accounts v2 recipient accounts (`identity.country=RO`, `configuration.recipient.capabilities.stripe_balance.stripe_transfers.requested=true`, `dashboard=express`). Providers are companies; QR partners can be individuals or companies.
- The platform responsibility defaults are explicitly set to `fees_collector=application` and `losses_collector=application`; the platform therefore bears Stripe fees and connected-account negative-balance liability.
- Existing Accounts v1 connected-account IDs are not recreated or migrated implicitly. A per-recipient `stripe_api_version` marker routes legacy accounts through v1 retrieval/onboarding and new accounts through v2.
- New onboarding uses `/v2/core/account_links` with `use_case.type=account_onboarding`. Status checks use the v2 `configuration.recipient.capabilities.stripe_balance.stripe_transfers.status`, not deprecated `payouts_enabled` as the Stripe source of truth.
- The monthly payout runner re-fetches the v2 recipient capability immediately before creating a transfer and holds payouts if Stripe cannot confirm an active capability.
- Provider confirms the activity after its scheduled date/time. Only completed, undisputed allocations enter monthly payout processing. This is currently a provider self-confirmation; customer confirmation, attendance QR scanning, evidence upload and an admin dispute workflow are not yet implemented.
- Monthly payout runner creates idempotent transfers from the original charge. Missing/unverified recipients remain unpaid and are retried in later monthly runs.
- Partial refunds are allocated proportionally to provider, partner and FiiViu shares. If a recipient has already been paid, the corresponding transfer is reversed proportionally.
- Disputes hold future payouts. A won dispute can restore payout eligibility; a lost dispute remains held and the platform bears the Stripe dispute debit.
- Legacy `legacy_connect` and `fiiviu_fee_20_direct_80` bookings retain their historical model.

## Safety controls

- Every Stripe operation requires `STRIPE_MODE` to match the secret-key prefix. Test mode is enabled for isolated verification. Live checkout additionally requires both `STRIPE_LIVE_CHECKOUT_ENABLED=true` and `STRIPE_CONNECT_PAYOUTS_ENABLED=true`; live transfers and refund reversals require the latter. These switches remain disabled until separately authorized.
- Monthly Connect payout cron: `0 5 1 * *`; legacy settlement cron remains separate.
- Migrations 028 and 029 were applied only to the isolated preview D1. Migration 029 adds `connect_recipients.stripe_api_version`; existing rows default to `v1` so historical connected accounts retain their API path.
- No production migration was applied and no production deployment was run for this branch.
- The dedicated Connect preview profile points only to the isolated D1 database and preview R2 bucket. It has no production route and no payout cron. It does have a preview email binding; any outbound email is an external side effect and must be treated as such. QA bootstrap email is gated to the preview hostname, test mode and its dedicated bootstrap secret.
- Production deploy workflow performs read-only checks for migration 028 tables and blocks deployment while legacy 20/80 and 14-day legal wording remains.

## Isolated preview deployment and webhook

Preview hostname: `https://getlocalis-preview.nasti8311.workers.dev`

- Worker: `getlocalis-preview`.
- D1: `getlocalis-connect-preview` (isolated; migration 028 applied).
- R2: `fiiviu-provider-images-preview` (EU jurisdiction).
- `STRIPE_MODE=test`, `UNDER_CONSTRUCTION=false`, and the preview public URL are configured.
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `STRIPE_CONNECT_V2_WEBHOOK_SECRET` are present as encrypted Cloudflare Worker secrets. Their values are intentionally never read or exposed.
- A dedicated active Stripe Sandbox snapshot webhook endpoint targets `/api/stripe/webhook` on this preview hostname and subscribes to the payment, refund and dispute events used by the handler. A duplicate endpoint created during setup is disabled.
- A Stripe Accounts v2 thin-event destination is enabled in the Sandbox with `events_from=["@accounts"]` and targets `/api/stripe/connect-v2-webhook` on the isolated preview Worker. It subscribes to `v2.core.account[requirements].updated`, `v2.core.account[configuration.recipient].capability_status_updated`, and `v2.core.account[configuration.recipient].updated`. The handler retrieves the Account v2 object as the source of truth and synchronizes recipient capability state; the monthly payout runner still performs a fresh capability check before each transfer.
- The encrypted preview secret `STRIPE_CONNECT_V2_WEBHOOK_SECRET` was updated with the signing secret from the active `@accounts` event destination. The user-triggered `v2.core.event_destination.ping` was delivered successfully on 2026-12-28 with HTTP 200 and response `{"received":true,"ignored":true}`. This confirms signature verification and ping handling only; it does not yet prove delivery/processing of connected-account events. Do not copy the secret into chat.
- The Stripe signing secret was entered directly in Cloudflare; it was not copied into GitHub, source code or chat.

Preview configuration and webhook signature verification are confirmed. The Accounts v2 `@accounts` destination ping succeeded, but actual connected-account event delivery is **not yet end-to-end verified**. One incomplete synthetic Accounts v2 sandbox recipient was created directly for inspection; it is not onboarded, has no external bank account and cannot receive transfers. A separate 25.00 EUR sandbox checkout was successfully recorded with an 80/0/20 allocation, then fully refunded; the refund webhook updated the isolated D1 allocation and booking to `refunded`. No Connect transfer or payout was executed. The prior QA run also exposed a mismatch between the booking number shown on the confirmation page and the one in the confirmation email; the checkout code was subsequently changed to use the server-generated booking ID, but a fresh end-to-end confirmation-page/email regression run remains outstanding. Do not treat the sandbox charge/refund or destination ping as proof that recipient onboarding, 80/5/15 settlement, transfer execution or bank payouts work.

No `fiiviu.ro` route, production D1/R2 binding, production email binding, production secret, production cron or production booking data was changed for this setup. The prior preview D1 remains untouched.

## Required before any production rollout

1. Confirm the preview Stripe secret is a test-mode key through a safe mode check; never reveal the key value.
2. Keep the platform and recipient onboarding tests independent of the user's future company registration. Unit/integration tests should mock the Accounts v2 API and webhook payloads using synthetic fixtures, without claiming Stripe onboarding is complete. A real sandbox recipient onboarding attempt may still require valid representative/company details and platform eligibility; do not invent those details or ask the user to register early. When valid test details are available, any resulting account must be linked only to synthetic records in the isolated preview D1.
3. The Accounts v2 thin-event destination and its separate signing secret are configured, and the destination ping has passed. First add deterministic mocked webhook tests for `v2.core.account[requirements].updated` and `v2.core.account[configuration.recipient].capability_status_updated`; actual Stripe event delivery remains an external integration test. Add isolated payment/webhook regression coverage for successful and failed 80/20 and 80/5/15 allocations, retries, duplicate-event idempotency and D1 persistence.
4. Test monthly payout reruns, recipient onboarding failures, idempotency, and transfer reconciliation in Stripe test mode.
5. Test full and partial refunds before and after transfers, including transfer reversals and exact-cent rounding.
6. Test dispute creation, won and lost outcomes; verify payout holds and platform balance effects in Stripe test mode.
7. Update and version customer terms, provider agreement, affiliate agreement, cancellation/refund policy and privacy disclosures. Existing legal pages still describe the legacy 20/80 checkout and the 14-day affiliate hold.
8. Obtain Romanian legal/accounting review for PSD2/commercial-agent structure, consumer disclosures, DAC7, VAT, supplier invoicing and RO e-Factura. This implementation is not a legal opinion.
9. Build and test customer/provider invoice generation, credit notes, VAT handling, RO e-Factura and DAC7 reporting; none of these are implemented by this branch.
10. Add an admin reconciliation interface for payout batches, transfer failures, refunds, reversals, disputes and missing recipient onboarding.
11. Define the commercial treatment of cancellations less than 24 hours before the activity. Current code does not automatically refund the full-value charge and holds the allocation; the contracts must explicitly define who receives any late-cancellation proceeds.
12. Review production D1 and Stripe settings, reconcile legacy bookings, then separately authorize any production migration and deployment.

## Known launch limitations

- Activity completion currently relies on provider self-confirmation. Customer confirmation, attendance QR scanning, evidence upload and an admin dispute workflow are not implemented.
- The admin reconciliation interface and invoice/e-Factura/DAC7 workflows are not implemented.
- Romanian legal and accounting review is still required.
- The production deploy gate intentionally blocks rollout until the schema and legal copy are ready.


## Isolated Connect demo simulator

- The dedicated preview profile enables `DEMO_MODE=true`; production configuration does not.
- Demo mode is accepted only with `STRIPE_MODE=test`, an `sk_test_` key, and a `workers.dev` or localhost app hostname.
- Synthetic recipient IDs and `demo_transfer_*` / `demo_reversal_*` ledger references are not Stripe objects.
- Monthly marketplace payout processing writes simulated transfer records without calling Stripe Transfers or Accounts APIs for demo recipients. Refund reversals are simulated only for demo transfer IDs; demo mode refuses to reverse real Stripe transfer IDs.
- The 80/20 and 80/15/5 allocation snapshots are unchanged. This simulator is not a Stripe Connect sandbox E2E test and does not prove that a real connected account can receive funds.
- Live keys, live mode, and the production hostname cannot enable the simulator. No production config, route, D1, R2, or secret is changed.

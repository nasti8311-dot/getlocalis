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
- Monthly Connect payout cron: `0 5 1 * *`; legacy settlement cron remains separate.
- No production migration was applied and no production deployment was run for this branch.
- The dedicated Connect preview profile points only to the isolated D1 database and preview R2 bucket. It has no production route, production email binding or payout cron.
- Production deploy workflow performs read-only checks for migration 028 tables and blocks deployment while legacy 20/80 and 14-day legal wording remains.

## Isolated preview deployment and webhook

Preview hostname: `https://getlocalis-preview.nasti8311.workers.dev`

- Worker: `getlocalis-preview`.
- D1: `getlocalis-connect-preview` (isolated; migration 028 applied).
- R2: `fiiviu-provider-images-preview` (EU jurisdiction).
- `STRIPE_MODE=test`, `UNDER_CONSTRUCTION=false`, and the preview public URL are configured.
- `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` are present as encrypted Cloudflare Worker secrets. Their values are intentionally never read or exposed.
- A dedicated active Stripe Sandbox webhook endpoint targets `/api/stripe/webhook` on this preview hostname and subscribes to the payment, refund and dispute events used by the handler. A duplicate endpoint created during setup is disabled.
- The Stripe signing secret was entered directly in Cloudflare; it was not copied into GitHub, source code or chat.

Configuration is confirmed, but webhook delivery is **not yet end-to-end verified**. The isolated D1 currently contains zero processed webhook events, payment events, Connect recipients, marketplace allocations and payout batches. The Stripe Sandbox dashboard currently has no confirmed delivery test for the selected endpoint. Do not treat the presence of the encrypted secret as proof of successful event processing.

No `fiiviu.ro` route, production D1/R2 binding, production email binding, production secret, production cron or production booking data was changed for this setup. The prior preview D1 remains untouched.

## Required before any production rollout

1. Confirm the preview Stripe secret is a test-mode key through a safe mode check; never reveal the key value.
2. Create synthetic provider and QR-partner Connect test accounts in Stripe Sandbox and link them only to synthetic records in the isolated preview D1.
3. Run successful and failed test payments for both 80/20 and 80/5/15 allocations; verify webhook signatures, retries, duplicate-event idempotency and D1 persistence.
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

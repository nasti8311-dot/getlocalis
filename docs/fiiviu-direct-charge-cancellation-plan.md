# FiiViu payment model — implementation and launch checklist

Status: held Separate Charges and Transfers implementation in draft PR #314; no merge or production deployment. The prior Direct Charge implementation is superseded for new bookings. Preview schema migrated; Stripe Sandbox end-to-end validation and legal review remain blockers.
Branch: `feat/fiiviu-direct-charge-cancellation`
PR: https://github.com/nasti8311-dot/getlocalis/pull/314
Base PR: https://github.com/nasti8311-dot/getlocalis/pull/311

## Confirmed commercial rules

- Provider is the seller and contracting party for the experience; FiiViu is the intermediary marketplace.
- New bookings: 100% paid online at checkout; no on-site balance.
- Direct booking: provider 80%, FiiViu 20%.
- Affiliate booking: provider 80%, FiiViu 15%, affiliate 5%.
- FiiViu bears Stripe processing fees from its own commission; provider 80% and affiliate 5% are not reduced.
- Full cancellation and full refund are available through the exact 24-hour cutoff (inclusive).
- Experience time is Bucharest local time (`Europe/Bucharest`); cutoff comparisons use UTC and must handle DST.
- Historical bookings retain their original model, terms and allocation.
- Late cancellation and no-show treatment are not defined. Keep manual review; do not infer a refund policy.

## Previous Direct Charge implementation — superseded

The earlier PR version created the PaymentIntent in provider-account context. That credited the provider's connected balance at checkout and did not meet the subsequently confirmed requirement to hold the provider's 80% until the experience had actually taken place. It must not be used for new bookings.

## Current draft target on PR #314 — held Separate Charges and Transfers

- Marketplace checkout creates the full-value PaymentIntent on FiiViu's platform account and sets `on_behalf_of` to the provider as settlement merchant. The charge has a `transfer_group`, but no `application_fee_amount`, `transfer_data[destination]`, or connected-account request header.
- New bookings are tagged `connect_sct_held_v2`. The older `connect_separate_charges_transfers_v1` model remains distinct for historical bookings so their terms and settlement interpretation are not silently changed.
- Provider Accounts v2 request both Merchant (`card_payments`) and Recipient (`stripe_transfers`) configurations. Readiness requires card payments, transfers and payouts to be active.
- Successful-payment webhook writes a held allocation row. No provider or affiliate transfer is created at checkout.
- The provider completion endpoint records an auditable provider confirmation only after the scheduled experience time. Only completed, dispute-clear allocations are eligible for the monthly provider/affiliate transfer process.
- Transfers use the gross agreed allocations: provider 80%, affiliate 5% where applicable. FiiViu retains 20% or 15%; Stripe processing fees are borne by FiiViu and do not reduce provider/affiliate shares.
- The existing full-value cancellation/refund path acts on the platform PaymentIntent before transfers. After any transfer, reversals and recovery remain explicit reconciliation operations.
- Historical bookings retain their original payment model and terms. The prior Direct Charge code remains only for compatibility/testing and is not the new marketplace checkout route.

This is still a draft integration. The precise Romanian platform/provider country combination, Accounts v2 dual configuration, `on_behalf_of` settlement-merchant behavior, payment-method availability, and Stripe balance/transfer constraints require isolated Sandbox validation and confirmation with Stripe. The legal permissibility of holding funds in FiiViu's Stripe balance is a separate Romanian/EU legal and accounting gate.

## Stripe architecture fit — held SCT is the current candidate

The owner-confirmed requirement is incompatible with provider-context Direct Charges because those credit the provider's connected balance when the customer pays. Destination Charges also do not meet the per-booking hold requirement because funds are routed automatically with the charge.

The draft therefore uses Separate Charges and Transfers:
- The platform creates the full-value charge and controls when transfers are created.
- The provider is set as settlement merchant through on_behalf_of; this Stripe designation does not by itself determine the legal seller, VAT position or consumer-law obligations.
- Provider accounts request both Accounts v2 Merchant and Recipient configurations: Merchant supports the provider's settlement-merchant role for on_behalf_of; Recipient enables later platform transfers.
- FiiViu bears platform charge fees and platform negative-balance exposure for the charge/refund/dispute flow. The provider and affiliate receive their gross agreed shares only after completion.
- Stripe documentation describes Accounts v2 accounts as supporting any or all Customer, Merchant and Recipient configurations. The exact combined Romanian account setup, cross-border country pair, capabilities and payment-method eligibility still require isolated Sandbox validation and confirmation with Stripe.

References:
- https://docs.stripe.com/connect/separate-charges-and-transfers
- https://docs.stripe.com/connect/charges
- https://docs.stripe.com/api/v2/core/accounts/create
- https://docs.stripe.com/connect/accounts-v2/connected-account-configuration

## Implementation currently on PR #314

- Marketplace checkout resolves a provider dual-config Accounts v2 account, requires Merchant card payments plus Recipient transfers/payouts to be active, calculates 80/20 or 80/15/5 server-side, and creates the full-value PaymentIntent on the platform with provider on_behalf_of and transfer_group.
- PaymentIntent metadata is validated against on_behalf_of and transfer_group during booking finalization and webhook allocation.
- The successful-payment webhook creates a held marketplace allocation. No provider or affiliate transfer is created at checkout.
- Provider completion is authenticated and rejected until after the scheduled Bucharest-local experience start. It records completion in the allocation ledger; only completed, dispute-clear allocations are selected by the monthly provider/affiliate transfer process.
- Monthly transfers use the gross provider and affiliate shares, less only any reconciled refunds. Stripe processing fees remain FiiViu's expense and are not deducted from those shares.
- Full-value cancellation refunds the platform PaymentIntent within the inclusive 24-hour window. Disputes hold unsettled allocations; transfer reversals and failed transfer recovery use explicit reconciliation paths.
- Historical payment models remain supported without rewriting old booking terms. Previous Direct Charge functions and ledger tables remain compatibility-only and are not called by the new marketplace checkout.
- Customer/provider/affiliate pages, booking confirmation, cancellation UI, email markup and German/English/Romanian legal copy continue to identify full online payment and no on-site balance.
- Live checkout and live transfer execution remain behind explicit safety switches.

Validation still outstanding: actual Stripe Sandbox onboarding/checkout/refund/transfer tests, browser-level preview smoke test, remote EmailJS template verification, Stripe platform/country/capability confirmation and qualified Romanian/EU legal/accounting review. Mocked contract tests do not replace these gates.

## Stripe-managed risk and embedded provider components

The provider Merchant configuration uses:
- `fees_collector: application`: FiiViu bears Stripe processing fees through the platform application-fee balance.
- `losses_collector: stripe`: Stripe manages negative-balance risk and connected-account remediation.
- `dashboard: none`: providers use the FiiViu dashboard, with Stripe Connect embedded components for Stripe account tasks.

Stripe requires the platform to expose the embedded Account Onboarding, Account Management and Notification Banner components when Stripe manages connected-account negative balances. The provider dashboard now mounts these components through Connect.js and creates a short-lived `/v1/account_sessions` session server-side, bound to the authenticated provider's Merchant account. The AccountSession endpoint enables all three required components and refuses requests without an authenticated provider, a registered Merchant account, a matching Stripe mode and a matching publishable key.

Runtime configuration requirement: set `STRIPE_PUBLISHABLE_KEY` in the Cloudflare Worker environment alongside the matching `STRIPE_SECRET_KEY` and `STRIPE_MODE`. Preview must use `pk_test_`; production would require `pk_live_` only after a separately approved release. The publishable key is public, but must match the secret-key mode. This repository change does not set or rotate Cloudflare secrets/configuration.

The embedded-components implementation is covered by mocked AccountSession contract tests. It has not yet been verified in a browser or against an actual Stripe Sandbox Merchant. The browser-loaded Connect.js module is pinned to `@stripe/connect-js@3.3.38`.

## Preview database migration

Migration `030_marketplace_direct_charges.sql` was applied successfully to the isolated Cloudflare D1 preview database only:

- Database: `getlocalis-connect-preview`
- Database ID: `52aa2de4-6587-4ad5-a598-b4d8a6a1d5f0`
- Account: preview Cloudflare account
- Created and verified: `marketplace_direct_charge_bookings`, `marketplace_provider_merchants`, and their four indexes.
- Verified both new tables contain zero rows after migration.
- Verified migration tracking includes `029_connect_accounts_v2.sql` and `030_marketplace_direct_charges.sql`.
- No production database was queried for writes or modified. The production database binding remains `fiiviu-payouts`.

## Validation

Validation snapshot: 2026-12-30.
- Current PR #314 head: `b015e14f659ad1b114ad485d2cafb69b4a4179b9`.
- Latest GitHub Actions `Validate` run for that exact head: successful (run `52630769909`).
- The completed validation job passed syntax checks, workflow YAML validation, launch-hardening tests, privacy/consent tests, marketplace allocation tests, Stripe Accounts v2 regression tests, direct-charge allocation/cancellation tests, Merchant onboarding tests, connected-account charge/refund tests, and Wrangler/Worker bundle validation.
- The PR description records successful isolated Worker deployment, preview D1 marker check, and `/api/offers` HTTP 200 health check, plus a successful Cloudflare Pages preview deployment.
- PR #311 base checks were previously recorded as 7/7 successful; its branch remains a separate unmerged dependency.
- PR #314 currently has no submitted review threads or review submissions.
- Preview migration status remains as described above; production was not modified.

Automated checks and successful preview deployment do not prove that Stripe Sandbox onboarding, payment, webhook, affiliate transfer or refund works end to end. No full browser smoke test has been completed.

## Remaining launch blockers

1. Create a synthetic Accounts v2 Merchant in Stripe Sandbox using Stripe's documented test data and a reserved test-only provider fixture. No real provider or real identity is required; do not use fabricated real-world personal data or production accounts. The connected Stripe API tool does not expose POST /v2/core/accounts, so the isolated Worker/test harness must perform the Sandbox request.
2. Run full Sandbox tests: Merchant onboarding and active capability, provider-context checkout, payment/webhook finalization, 80/20 and 80/15/5 allocations, affiliate transfer after completion, full refund with application-fee reversal, affiliate transfer reversal, pending/failed refund handling, retries and disputes.
3. Verify Stripe processing-fee debits, Stripe-managed negative-balance handling, and the required embedded onboarding/account-management/notification-banner components in Sandbox and a browser. Configure the matching `STRIPE_PUBLISHABLE_KEY` in the preview Worker before browser validation.
4. Verify the actual remote EmailJS template contains and uses `mail_payment_summary` and `mail_cancel_policy`; repository markup alone does not update the remote template.
5. Owner must decide late-cancellation and no-show treatment and approve the manual-review workflow.
6. Qualified counsel/accountant in the actual company jurisdiction must review provider-as-seller terms, customer disclosures, invoices/receipts, VAT/tax, consumer rights, disputes and risk allocation. Romanian review is required if the entity or operations are Romanian.
7. Perform a browser-level smoke test on the preview when a no-cost, authorized browser path is available. No paid browser service is authorized.

## Safety and release gate

- PR #314 remains draft and unmerged; PR #311 remains draft and unmerged.
- No production D1 migration, production deployment, production secret/configuration change, live Stripe resource, live payment, transfer or payout has been performed.
- Do not merge or deploy until the Sandbox, operational, EmailJS and legal blockers above are closed.


## Stripe Connect business-model classification gate (2026-12-30)

Stripe's own Connect business-model guidance distinguishes:
- **SaaS platform:** the connected business accepts payments directly from its own customers; the connected account is usually the Merchant of Record (MoR); Stripe recommends Direct Charges.
- **Marketplace:** the platform provides a platform-branded storefront for connected-account services; the platform is usually MoR; Stripe recommends Destination Charges or Separate Charges and Transfers and is ultimately responsible for connected-account negative balances.

FiiViu's product is a platform-branded discovery and booking storefront, which resembles Stripe's Marketplace definition. The owner has separately and explicitly chosen the provider as the contractual seller and FiiViu as intermediary. That legal/commercial decision resembles Stripe's SaaS/direct-charge MoR pattern. Stripe's integration planner therefore surfaces a material classification mismatch: it recommends Direct Charges for SaaS, but Marketplace charge flows for a platform-branded storefront. This is not a code defect and must not be silently resolved by changing the seller model or charge type.

**Launch blocker:** obtain written Stripe confirmation that FiiViu's actual platform profile, provider-as-seller contracts, customer journey, country setup and fee/risk allocation are eligible for Accounts v2 Merchant Direct Charges with `fees_collector: application` and `losses_collector: stripe`. If Stripe classifies FiiViu as a Marketplace, stop and re-evaluate the legal seller model and charge architecture with qualified counsel before changing implementation. Do not treat successful mocked tests or a Sandbox API call as Stripe approval of the business model.

Reference: https://docs.stripe.com/connect/saas-platforms-and-marketplaces

### Candidate alternative to preserve provider-as-seller

Stripe's Connect charge guide describes destination charges as the usual fit when customers transact with a platform-branded marketplace, and explicitly allows the connected account to be the business of record by setting `on_behalf_of`. Stripe's Accounts v2 guidance says indirect charges use the Recipient configuration and require `stripe_balance.stripe_transfers` on the connected account.

A candidate that may preserve FiiViu's provider-as-seller contracts while aligning with Marketplace guidance is therefore:
- Platform creates a **Destination Charge** and sets `on_behalf_of` to the provider's connected account, so the provider is the business of record/settlement merchant.
- Provider is represented with an Accounts v2 **Recipient** configuration and active `stripe_transfers` capability, rather than a Merchant-only Direct Charge account.
- FiiViu owns pricing and negative-balance risk (`fees_collector: application`, `losses_collector: application` where applicable). Stripe's marketplace guidance says the platform must own connected-account losses.
- `transfer_data.destination` sends the provider share; an application fee retains FiiViu's 20%. For affiliate bookings, FiiViu later transfers the affiliate's 5% from its retained share after confirmed completion, leaving 15% platform commission before Stripe fees.
- Stripe processing fees, refunds and disputes debit the platform. This changes FiiViu's risk exposure and requires explicit owner approval plus written Stripe confirmation.

This is a research candidate only. It has **not** been implemented or tested. It may preserve the provider's seller role, but the platform would bear chargeback/refund/negative-balance exposure. Do not switch to this model without the owner's explicit approval.

References:
- https://docs.stripe.com/connect/charges
- https://docs.stripe.com/connect/accounts-v2/connected-account-configuration
- https://docs.stripe.com/connect/saas-platforms-and-marketplaces

## Release decision added 2026-12-29

The direct-charge design remains the only implementation currently aligned with the owner's explicit provider-as-seller decision, but Stripe's published guidance generally positions destination charges for marketplaces and direct charges for connected merchants transacting directly with their customers. This is a platform-profile/compliance confirmation gate, not a code-only question. The platform incorporation country and provider operating countries must be confirmed before choosing a production Connect route.

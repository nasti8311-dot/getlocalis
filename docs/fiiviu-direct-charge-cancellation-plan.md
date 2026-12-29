# FiiViu payment model decision and implementation plan

Status: implementation decision recorded; Stripe configuration and legal review still required.
Branch: `feat/fiiviu-direct-charge-cancellation`
Base: `feat/stripe-connect-marketplace-test`

## Product requirements (confirmed)

- Every new booking is paid 100% online at checkout. No balance is collected in person.
- Direct booking allocation: provider 80%, FiiViu 20%.
- Affiliate booking allocation: provider 80%, FiiViu 15%, affiliate 5%.
- A customer may cancel for a full refund until exactly 24 hours before the scheduled experience start.
- The cutoff is inclusive: at exactly start-time minus 24 hours, a full cancellation/refund is still permitted; after that instant the free-full-refund window has ended.
- The experience's local time is authoritative. FiiViu experiences are in Bucharest, so persist/interpret the local booking date and time in `Europe/Bucharest`, convert to UTC for comparisons, and handle DST explicitly.
- New booking UI, checkout, confirmation, provider/affiliate dashboards, emails, cancellation flow, and all relevant legal pages must describe the same full-online-payment model.
- Historical bookings retain their original payment model and terms; do not retroactively recalculate them.

## Payment architecture requirement

The owner has confirmed the legal/business relationship: **the experience provider is the seller and contracting party for the experience; FiiViu acts only as an intermediary/marketplace**. The payment architecture must reflect that allocation of roles. The existing PR #311 implementation uses a platform PaymentIntent with the `connect_separate_charges_transfers_v1` model and later transfers; do not carry that model into new bookings.

Selected architecture to implement and verify: Stripe Connect **direct charges** on the provider's connected account, with an `application_fee_amount`. Accounts v2 providers must be Merchant accounts requesting `configuration.merchant.capabilities.card_payments`; recipient-only accounts cannot create direct charges. Affiliate recipients remain Recipient accounts with `configuration.recipient.capabilities.stripe_balance.stripe_transfers`. The branch contains an isolated merchant-account creation/status helper and tests, but it is not yet wired into provider onboarding or payment creation:
- Direct booking: provider connected account is charged 100%; FiiViu application fee is 20%.
- Affiliate booking: provider connected account is charged 100%; FiiViu application fee is 20% total, then FiiViu pays 5% of the gross booking value to the connected affiliate account from its commission proceeds. FiiViu's net commission is 15%.
- Do not create a platform charge for 100% of the booking and do not transfer the provider's 80% later.
- Verify Stripe Connect account capabilities, charge type, fee collection, cross-account transfer availability, and fee/refund behavior in test mode before claiming this flow works. If the affiliate transfer path is not available for the connected-account/platform configuration, stop and document the limitation rather than silently switching to separate charges and transfers.
- Store the Stripe charge/payment identifiers, recipient references, gross amount, currency, fee amounts, and idempotency keys per booking. Never derive financial shares from browser input.
- **Owner decision confirmed: FiiViu pays Stripe processing fees.** Configure and verify the applicable Accounts v2 `defaults.responsibilities.fees_collector=application` responsibility for provider Direct Charges. The provider's 80% and affiliate's 5% must not be reduced by card processing fees. FiiViu's 20% direct-booking fee / 15% affiliate-booking net commission is the agreed gross commission before FiiViu's own processing costs; FiiViu bears those costs from its commission. Verify actual Stripe behavior and settlement reporting in test mode before claiming completion.
- Provider Merchant account configuration now explicitly uses `fees_collector=application` (FiiViu pays processing fees) and `losses_collector=stripe` (Stripe-managed responsibility for unrecoverable negative balances on the connected provider account). Stripe's current Accounts v2 Express configuration guidance supports this platform-owned pricing + Stripe-owned losses combination. This must still be confirmed in the connected Sandbox account and reflected in the provider agreement/risk disclosures before launch; do not silently change either responsibility later because Stripe does not allow updating them after Merchant configuration is added.
- The intended commercial role is confirmed: provider = seller/contracting party; FiiViu = intermediary. Before launch, Romanian counsel/accountant must validate the provider terms, customer checkout disclosures, invoices/receipts, VAT/tax handling, consumer rights and dispute/contact flows against this model. Direct charges align the Stripe charge with the provider account, but Stripe account configuration alone does not determine legal status.
- For full direct-charge refunds, refund the connected-account charge and explicitly refund the application fee (Stripe's `refund_application_fee` behavior); a normal charge refund does not by itself mean the platform fee is returned. Test this exact path in Sandbox.

## Refund and cancellation behavior

- Before or exactly at the 24-hour cutoff: cancel the booking and issue a 100% refund through the charge's connected account. Reverse/refund the application fee proportionally (for a full refund, reverse the full fee). If an affiliate commission has already been transferred, reverse/recover that 5% as part of the same idempotent refund workflow; if it cannot be reversed, place the booking/refund into an explicit reconciliation state and alert admin.
- Refund processing must be idempotent across retries and duplicate Stripe webhooks. Persist the requested refund, Stripe result, fee reversal, affiliate reversal, and booking state.
- At less than 24 hours: do not automatically issue a full refund under the free-cancellation rule. The exact late-cancellation policy (no refund, partial refund, discretionary refund, or other treatment) is **not yet specified** and must not be invented in code or legal copy. Provide a safe manual-review path until the owner decides.
- A no-show is not automatically equivalent to a cancellation; define it separately before launch.
- Preserve Stripe dispute handling and make sure disputed funds are not paid out twice.

## Migration and compatibility

- New bookings use a new explicit payment-model marker (for example `connect_direct_charge_v1`), not the old separate-charges marker.
- Existing `legacy_connect`, `fiiviu_fee_20_direct_80`, and `connect_separate_charges_transfers_v1` bookings remain readable and are handled according to their stored model.
- Do not modify production D1, production Worker routes, production secrets, live Stripe settings, or production legal pages as part of this branch.
- Test mode only; no real customer payments, transfers, or payouts.

## UI and legal surfaces to update

- Public offer detail and checkout: total payable online, no on-site balance/payment methods.
- Booking confirmation and booking-management/cancellation pages.
- Provider onboarding and provider dashboard: gross booking, provider net share, FiiViu fee, refunds, and payout status.
- Affiliate application/terms/dashboard: 5% share on eligible fully paid bookings, reduced/removed proportionally on refunds; payout timing and method must be explicitly defined.
- Customer, provider, and affiliate emails/notifications.
- Customer booking terms, cancellation/refund policy, provider terms, affiliate agreement, and privacy/payment disclosures where applicable.
- Search for and remove legacy 20% online / 80% on-site wording only for the new model; historical bookings must keep accurate historical details.

## Required tests before preview acceptance

1. Direct booking 100% online: provider 80%, FiiViu 20%.
2. Affiliate booking 100% online: provider 80%, FiiViu net 15%, affiliate 5%.
3. Exact-cent rounding for EUR/RON and minimum/maximum supported amounts.
4. Missing, disabled, or unverified provider/affiliate Connect account fails closed before payment.
5. Exact cutoff: 24h+1s, exactly 24h, 24h-1s, DST transitions, Bucharest local time.
6. Full cancellation/refund before and at cutoff; no automatic full refund after cutoff.
7. Application fee reversal and affiliate commission reversal, including retry/duplicate-webhook idempotency and insufficient-balance recovery.
8. Payment failure, webhook replay, disputes, partial refund, provider/affiliate onboarding failures.
9. UI regression across mobile/desktop and all supported languages.
10. Legal wording reviewed by qualified Romanian counsel/accountant before launch.

## Explicitly not authorized

No merge, production deployment, production schema migration, production secret/configuration change, live Stripe mode, real payments, or live payouts. Preview must remain isolated and use Stripe test keys.

## Additional implementation groundwork added

- `stripe-connect-v2-direct-charge.js` contains a separate Accounts v2 Merchant-account creation helper for provider direct charges. It requests `card_payments`, uses a distinct idempotency namespace, assigns processing-fee responsibility to the application (FiiViu), and deliberately leaves negative-balance/loss responsibility unspecified pending an owner decision. It also exposes a fail-closed merchant capability readiness check.
- `tests/stripe-connect-v2-direct-charge.test.js` covers the Merchant configuration, FiiViu fee responsibility and active/pending/restricted card-payments status.
- `migrations/030_marketplace_direct_charges.sql` adds a separate direct-charge ledger with cancellation cutoff, application-fee refund, affiliate transfer/reversal and reconciliation fields. It is not applied to any database.
- `stripe-connect-direct-payments.js` now provides isolated Stripe API primitives to create and retrieve PaymentIntents in the provider's `Stripe-Account` context and to issue a full refund in that same context with `refund_application_fee=true`. It requires stable idempotency keys and validates the amount, fee, currency and connected-account ID before making a request. Four local Node tests pass for account scoping, application-fee amount, refund-fee return and invalid inputs.
- Provider Merchant onboarding groundwork is now separate from legacy Recipient accounts: a new `marketplace_provider_merchants` registry is included in migration 030; `/api/provider/direct-charge-onboarding` creates a Merchant account and onboarding link; `/api/provider/direct-charge-status` checks its active `card_payments` capability; the provider dashboard now calls these endpoints; Accounts v2 webhook handling syncs Merchant capability updates. Existing Recipient account records and IDs are not overwritten.
- `finalizePaidBooking` now retrieves a `connect_direct_charge_v1` PaymentIntent using the provider's connected-account context and validates that provider share + application fee equal the gross amount, and that FiiViu's net commission + affiliate share equal the application fee. It skips the legacy platform settlement ledger for direct-charge bookings.
- The Stripe webhook handler recognizes the new direct-charge model, verifies the webhook's connected account matches the provider account in PaymentIntent metadata (including duplicate-event retries), and finalizes the booking. Customer cancellation within the free window uses a provider-context full refund with explicit application-fee refund. After the 24-hour cutoff, new direct-charge cancellations return a manual-review response instead of silently applying an undefined refund policy.
- The Merchant helper's provider-email validation was corrected, and its tests now cover Merchant retrieval plus Merchant capability webhook event types.
- CI has a dedicated step for the provider-context direct-charge/refund primitives. A new successful GitHub Actions run for the latest branch commits has not yet been confirmed.
- These are still groundwork only. The production-facing checkout route in `marketplace-entry.js` still creates the existing platform-side separate-charge PaymentIntent, provider onboarding still creates Recipient accounts, and the Stripe webhook/finalizer still follows the existing settlement path. The direct-charge flow is therefore **not enabled**. The next integration steps are: create and track separate provider Merchant accounts without overwriting existing Recipient accounts; verify Merchant `card_payments` readiness; switch only new checkout requests to provider-context PaymentIntents with server-calculated 20% application fees; finalize connected-account PaymentIntents from webhooks; and implement idempotent connected-account cancellation/refund plus affiliate commission handling. Do not activate checkout until those steps and the D1 ledger migration have been tested end to end.


## Implementation progress — 2026-12-29

The branch now contains an initial end-to-end Direct Charge path:
- Marketplace checkout resolves the provider's Accounts v2 Merchant account, verifies active `card_payments`, calculates 80/20 or 80/15/5 server-side, and creates the PaymentIntent in the provider account with `application_fee_amount`.
- The checkout bridge carries the connected provider account into browser-triggered booking finalization; finalization retrieves the PaymentIntent in that connected-account context.
- Successful payment finalization writes the direct-charge ledger row, including the UTC cancellation cutoff derived from the Bucharest-local start time.
- The Stripe webhook pays a verified affiliate's 5% share from FiiViu's application-fee proceeds using an idempotent platform transfer.
- Full Direct Charge refunds reverse the application fee; the cancellation ledger helper also attempts to reverse a previously paid affiliate transfer and flags failed reversals for reconciliation.
- Provider onboarding/status routes and provider-page controls for Merchant accounts are present on this branch.

Validation: GitHub Actions Validate run #2494 passed on commit `3e892f583430382cb9374fc74d43d2dabdf88f5b`, including JavaScript syntax, workflow YAML, regression tests, Direct Charge tests, and Wrangler dry-run.

Not launch-ready yet:
- Migration `030_marketplace_direct_charges.sql` has not been applied to any database.
- No end-to-end Stripe Sandbox checkout/webhook/refund run has been completed.
- Verify the Stripe Sandbox accepts the selected `fees_collector=application` + `losses_collector=stripe` Express Merchant configuration and confirm the platform's fee debits and Stripe-managed negative-balance behavior.
- Provider/affiliate dashboards, customer confirmation and email wording, checkout disclosures, and legal pages still need a full consistency pass.
- Cancellation treatment inside 24 hours and no-show treatment still require an explicit owner/legal decision.
- PR #314 remains draft and unmerged. No deployment, production D1 change, live payment, transfer, or payout has been performed.


### Additional hardening — 2026-12-29
- Provider onboarding now asks for the correct Stripe legal-entity type and contact email rather than assuming every provider is a company with an already populated email address.
- Provider Direct Charge dashboard totals are calculated from the direct-charge ledger net of refunds; they no longer describe provider Direct Charge proceeds as monthly FiiViu payouts.
- Direct Charge refund webhooks retrieve refund records in the signed connected-account context (including the signed event account as a fallback if the booking ledger finalization is still racing).
- Direct Charge disputes are persisted in the new ledger columns. A provider cannot complete a disputed activity or trigger an affiliate transfer while a dispute is open or lost.
- Refund processing now distinguishes succeeded, pending, and failed refunds. Pending refunds do not trigger affiliate transfer reversals or display as completed; failed refunds restore the booking payment state for manual follow-up. Partial/external refunds that cannot be fully allocated are flagged for reconciliation.
- Direct Charge checkout now enforces the explicit live-checkout safety switch. Affiliate transfers enforce the live payout safety switch.
- Stripe Accounts v2 provider Merchant accounts use platform-owned processing-fee collection with Stripe-managed negative-balance responsibility. Stripe's current Accounts v2 documentation describes this as a supported Express configuration; verify it in the connected Sandbox before launch.
- GitHub Actions Validate passed for code head fe432c8dd4974db3f425ec08cd4a82c7fd366e6e, including the newest webhook account-context fallback and the checkout/affiliate live-safety guards.

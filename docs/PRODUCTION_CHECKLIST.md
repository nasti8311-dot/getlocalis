# FiiViu production launch checklist

## 1. Worker and routing

The production Worker entrypoint is `secure-entry.js`.

Required runtime bindings:

- D1: `DB` → `fiiviu-payouts`
- Email Service: `EMAIL`
- R2: `PROVIDER_IMAGES`
- Cron: `*/15 * * * *` for background offer translations. The same scheduled handler calls the legacy settlement processor, which must remain fail-closed and disabled unless the separate payout feature is deliberately reintroduced and approved.

Admin/provider routes are protected by their respective authentication mechanisms. Customer checkout uses the marketplace layer.

## 2. Required production secrets

Keep these server-side only:

- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `ADMIN_PAYOUT_KEY`
- `EMAILJS_PRIVATE_KEY`
- `RESEND_API_KEY` (fallback)

Do not place secret values in HTML, browser JavaScript, Git, or customer-visible D1 data.

The production deploy must fail closed if the GitHub Actions secret `STRIPE_WEBHOOK_SECRET` is missing. Configure it in the repository's Actions secrets before deploying; do not weaken the production smoke check to treat a missing webhook secret as healthy.

The public Stripe.js key belongs in the customer frontend and must match the same Stripe account and mode as `STRIPE_SECRET_KEY`.

## 3. Stripe mode boundary

Use Stripe **test/sandbox mode** for all current launch verification.

FiiViu has only been used with Stripe test/sandbox credentials; Stripe Live has never been enabled. Treat all existing Stripe payment and settlement records as test history, not evidence of real customer funds or provider liabilities.

The Worker accepts only a well-formed standard `sk_test_…` or `sk_live_…` secret key. Unknown/malformed key modes and webhook/PaymentIntent mode mismatches fail closed before booking or ledger processing. Do not switch to live mode until the authorized operator has completed the final live-account configuration and explicitly approved the change.

Keep test and future live Stripe accounts, webhook endpoints/secrets, and verification records separate. Never replay, pay, or convert historical test settlements into live transfers.

## 4. Active marketplace payment model

The active checkout model is **20/80 direct-to-provider**:

- The customer pays **20% of the total price online to FiiViu** through Stripe. This is FiiViu's intermediation fee under the current provider terms.
- The customer pays the remaining **80% directly to the provider at the venue**, using the payment methods enabled for that offer.
- FiiViu does not collect, hold, or transfer the 80% balance to the provider.
- The provider is responsible for collecting the on-site balance and issuing any receipt/invoice required for that amount.
- The online PaymentIntent amount is the 20% fee, not the full experience price.

Verify:

- published offers resolve their provider and price server-side;
- inactive providers are excluded from the public catalog and checkout;
- total price, online fee, provider balance, currency, guest count and booking identifiers are calculated/validated server-side;
- the PaymentIntent amount equals the calculated 20% online fee;
- PaymentIntent metadata identifies the active `fiiviu_fee_20_direct_80` payment model;
- checkout confirmation sends the PaymentIntent ID **and client secret** to server-side finalization;
- finalization accepts only a Stripe PaymentIntent with `status=succeeded`, matching mode and matching client secret;
- repeated finalization/webhook delivery is idempotent.

Do not describe the active model as a Stripe Connect split or as an automatic provider payout.

## 5. Booking access, cancellation and email

Verify:

- successful payment of the online fee creates exactly one booking;
- the booking stores the full experience total, the 20% online fee, the 80% provider balance and the active payment model separately;
- the booking receives a high-entropy access token;
- customer booking lookup requires both booking ID and access token;
- cancellation requires the booking's cancellation credentials and applies the actual offer terms and statutory consumer rights;
- a refund is initiated only after the server accepts the cancellation and determines a refund is due;
- EmailJS confirmation is the primary sender when configured;
- Resend is the fallback;
- the confirmation email contains the booking access link and accurately distinguishes the online fee from the on-site balance.

## 6. Provider security and onboarding

Provider-facing management uses the D1-backed cookie session model.

Verify:

- login validates the stored password hash;
- session tokens are stored hashed server-side;
- provider APIs derive provider identity from the authenticated session;
- browser input cannot select another provider's bookings or account;
- inactive providers cannot use the provider dashboard;
- new provider registration collects company identity, CUI, legal representative, registered address, business phone, Trade Register number, optional VAT number and an explicit trader self-certification;
- new provider accounts start with `verification_status=pending`; offer approval, public listing, availability and checkout remain blocked until an administrator records a verified decision with a written review note;
- the admin provider directory records verification decisions in `provider_verification_events`;
- existing providers are retained as `legacy_unverified` for compatibility and are not automatically certified by the migration. They must be manually reviewed and marked verified before public launch.
- existing providers can now submit missing company details through their authenticated provider portal; any profile update resets the status to `pending` and creates an audit event;
- before deploying the strict verification gate, contact all four currently stored providers and explain that their offers will be hidden from public catalog, availability and checkout until individually verified. The current production inventory contains four provider records and five active offers; three records lack company name, CUI and legal representative in the legacy fields;
- follow `docs/PROVIDER_TRADER_VERIFICATION_SOP.md` for reviewer checks, evidence minimisation, escalation and the still-open retention schedule.

The registration form and self-certification are not proof that all applicable marketplace trader-traceability, identity/electronic identification, registration, address, contact, payment-account, licensing or insurance checks are complete. The current form does not collect identity-document copies. An authorized reviewer must compare the submitted information with authoritative records and obtain/inspect any further evidence required by counsel before marking a provider verified. Stripe Connect onboarding is not a substitute for FiiViu's own applicable provider checks.

The privacy notice now describes the additional provider data. The concrete retention period for provider-verification records still needs to be defined in the internal retention and deletion schedule. Romanian legal review remains a launch blocker.

## 7. Legacy settlement records and payout boundary

The `booking_settlements` table and Stripe Connect transfer code are legacy infrastructure from an earlier payment model. They are **not** the settlement mechanism for the active 20/80 direct-to-provider checkout.

- Existing rows are historical Stripe test data, as confirmed by the owner.
- Keep historical rows for audit; do not replay, reset, migrate, or convert them into live transfers.
- Automatic provider payouts are disabled by a fail-closed environment guard. Do not enable `ENABLE_PROVIDER_AUTO_PAYOUTS` for the current 20/80 model.
- The admin dashboard must not present legacy settlement rows as actionable provider liabilities.
- Any future change to a Connect-based payment model requires a separate product, legal, accounting, Stripe-mode and operational design, followed by new tests and explicit approval.

Do not infer provider payables from the legacy settlement ledger.

## 8. D1 schema and migrations

Production D1 contains both active marketplace data and legacy settlement/audit tables.

Important:

- Apply only reviewed, versioned migrations through the controlled migration workflow.
- Do not use request-time DDL or ad-hoc production schema repair.
- Do not blindly execute historical migrations against production; inspect the current schema and migration state first.
- Keep historical test settlement data intact unless a separately approved data-retention or cleanup plan is prepared.

For launch verification, confirm the key active tables and fields exist rather than using runtime DDL as a deployment step.

## 9. Organizer/admin security

Verify:

- provider/offer management requires the admin credential or an approved server-issued admin session;
- deleting an offer with an existing booking deactivates it instead of deleting it;
- deleting an unreferenced offer removes it;
- admin API requests are not authorized solely by browser-stored credentials;
- CORS is restricted to configured application origins;
- admin revenue reporting never adds minor-unit amounts across different currencies.

## 10. Final end-to-end verification

In Stripe test mode, using a fresh dedicated test booking:

1. Open a published experience and verify provider, total price and offer terms.
2. Complete a test checkout and verify that Stripe charges only the 20% online fee.
3. Confirm the success page shows the booking ID.
4. Confirm the customer and provider notification emails arrive and show the correct 20/80 amounts.
5. Open the booking link and verify token protection.
6. Verify the D1 booking stores the full total, online fee, on-site provider balance, currency and payment model correctly.
7. Verify provider dashboard isolation and that the provider sees the 80% balance as due directly from the customer, not as a FiiViu payout.
8. Verify cancellation/refund behavior with a dedicated test booking and confirm the refund amount matches the actual policy and server-side result.
9. Confirm no Connect transfer or automatic payout is created for this payment model.

Do not use historical test bookings or settlement rows as substitutes for a fresh end-to-end test.

## 11. Go-live boundary

Code, GitHub CI and repository configuration can be hardened in the repository. A successful smoke test is not a full commercial launch approval.

The following require an authorized operator and, where relevant, Romanian legal/accounting review:

- final Cloudflare route/custom-domain and security configuration;
- production D1 schema and backup/restore verification;
- final Stripe webhook/dashboard verification in a separately configured Live account;
- confirmation of the legal merchant/contracting-party, tax, invoice and consumer-refund model;
- verified company identity and complete provider-trader verification workflow;
- final live payment, cancellation/refund and email tests after explicit approval.

Live Stripe activation is intentionally **not** part of the current launch-hardening changes.

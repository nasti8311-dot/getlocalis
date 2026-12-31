# FiiViu production launch checklist

## 1. Worker and routing

The production Worker entrypoint is `secure-entry.js`.

Required runtime bindings:

- D1: `DB` → `fiiviu-payouts`
- Email Service: `EMAIL`
- Cron: `*/15 * * * *` (the legacy settlement scheduler remains for historical/older settlement rows; new 20/80 bookings do not create provider payout settlements)

Admin/provider routes are session- or admin-key protected. Customer checkout uses the marketplace layer.

## 2. Required production secrets

Keep these server-side only:

- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `ADMIN_PAYOUT_KEY`
- `EMAILJS_PRIVATE_KEY` (only for the configured EmailJS path)
- `RESEND_API_KEY` (transactional email sender)

Do not place secret values in HTML, browser JavaScript, Git, or customer-visible D1 data.

The production deploy must fail closed if the GitHub Actions secret `STRIPE_WEBHOOK_SECRET` is missing. Configure it in the repository's Actions secrets before deploying; do not weaken the production smoke check to treat a missing webhook secret as healthy.

The public Stripe.js key belongs in the customer frontend and must match the same Stripe account and mode as `STRIPE_SECRET_KEY`.

## 3. Stripe mode boundary

All current launch verification remains in Stripe **test/sandbox mode**.

The Worker deliberately rejects checkout unless its Stripe secret is a test-mode key. Do not switch to live mode until the authorized operator has completed the final live-account configuration and explicitly approved the change.

Never use or modify existing test settlements as part of verification.

## 4. Marketplace checkout — current 20/80 model

New bookings use `fiiviu_fee_20_direct_80`:

- Customer pays **20% of the total booking value online** through Stripe to FiiViu.
- Customer pays the remaining **80% directly to the provider at the experience**, using the provider's configured on-site cash/card methods.
- FiiViu does not collect the 80% balance and does not send a Stripe Connect transfer for it.
- Without an affiliate, the online 20% is FiiViu's platform commission.
- With a valid affiliate reference, the online 20% is split economically into **15% FiiViu + 5% affiliate**. The affiliate's 5% is calculated against the net booking value after refunds.
- Stripe processing fees are borne by FiiViu; they do not reduce the provider's 80% or the affiliate's 5%.

Verify:

- published offers resolve their provider and price server-side;
- inactive providers are excluded from the public catalog and checkout;
- price, experience, provider and booking identifiers are resolved/validated server-side;
- the PaymentIntent amount equals the server-calculated 20% fee, not the full booking value;
- metadata records total booking value, online fee, provider due, payment model and validated affiliate reference;
- checkout confirmation sends the PaymentIntent ID **and client secret** to server-side finalization;
- finalization accepts only a Stripe PaymentIntent with `status=succeeded` and a matching client secret;
- repeated finalization/webhook delivery cannot revive a cancelled or refunded booking.

## 5. Booking access, cancellation and email

Verify:

- successful payment creates one confirmed booking with the full total, 20% online amount and 80% provider balance;
- the booking receives a high-entropy access token;
- customer booking lookup requires both booking ID and access token;
- the booking proof page verifies the 20% Stripe payment and displays the 80% amount still due to the provider;
- cancellation is free with a full refund of the online 20% through exactly 24 hours before the Bucharest-local experience start;
- later customer cancellations may be recorded before the experience starts, but the online 20% is not automatically refunded;
- provider cancellation refunds the online 20% in full;
- refund webhooks revoke the booking's paid proof, and webhook retries cannot restore it;
- customer, provider and admin notifications report the same payment split and cancellation result;
- email delivery is verified in the active provider's delivery logs, not inferred from a successful API response alone.

Booking date/time conversion must reject nonexistent spring-forward times and ambiguous autumn repeated times in `Europe/Bucharest`.

## 6. Provider security and on-site balance

Provider-facing management uses the D1-backed cookie session model.

Verify:

- login validates the stored password hash;
- session tokens are stored hashed server-side;
- provider APIs derive provider identity from the authenticated session;
- browser input cannot select another provider's bookings;
- inactive providers cannot use the provider dashboard;
- provider booking views show the total value and the 80% balance due on site;
- the provider's configured cash/card acceptance methods are displayed consistently to the customer.

Stripe Connect onboarding and provider Stripe payouts are not part of the current 20/80 payment model. Do not re-enable the old Connect payout path for these bookings.

## 7. Affiliate commission and manual payout accounting

Affiliate commission is separate from provider settlement:

- A validated affiliate reference is stored in Stripe PaymentIntent metadata.
- The affiliate earns **5% of the net booking value**; successful refunds reduce that commission proportionally.
- Commission is held until the configured hold period expires (default: 14 days after the scheduled experience time).
- Affiliate payouts are **manual bank/payment operations recorded by an authorized admin**. Saving a payout record does not itself send money.
- Balances and payout records must be kept separately in **EUR and RON**. Never add amounts in different currencies or subtract a payout in one currency from commission earned in another.
- Apply migration `030_partner_payout_currency.sql` before deploying the currency-aware affiliate payout code. The read-only production audit on 2026-12-30 found zero rows in `partner_payouts`; the EUR default therefore does not relabel existing production payout records. Re-check the row count immediately before applying the migration.
- The production deploy performs a read-only schema preflight for the payout currency column.

No provider 80% balance is held for later payout: it is collected directly by the provider at the venue.

## 8. D1 schema and migrations

Production D1 is migration-managed. Do not use runtime DDL or silently mutate production schema during a Worker request.

Before deployment:

- apply only the reviewed, pending migrations in order;
- verify the payout currency migration `030_partner_payout_currency.sql` is applied before the new affiliate payout API/UI;
- confirm required booking fields exist: `total_amount_cents`, `fiiviu_fee_cents`, `provider_due_cents`, `payment_model`, `partner_ref`, `currency`;
- run the production schema audit and confirm the read-only deploy preflight passes.

Do **not** blindly re-run historical migrations against a populated production database.

## 9. Admin and provider dashboards

Verify:

- provider/offer management requires the admin credential;
- deleting an offer with an existing booking deactivates it instead of deleting it;
- provider booking records show the 80% on-site amount, not a Stripe payout balance;
- affiliate dashboards display EUR and RON totals separately;
- admin affiliate payout selection requires an explicit currency and prevents paying more than the available balance in that currency;
- payout history preserves the currency of each recorded payout;
- DELETE CORS is restricted to the configured application origins.

## 10. Final end-to-end verification

In Stripe test mode, using synthetic test data:

1. Open a published test experience.
2. Complete a fresh 20% test checkout.
3. Confirm the success page and D1 booking show the same booking ID, total, 20% paid online and 80% due to provider.
4. Confirm customer, provider and admin notifications show the same amounts.
5. Open the booking link and verify token protection.
6. Verify a valid affiliate reference is preserved in PaymentIntent metadata and earns 5% in the booking currency.
7. Test a full refund and verify the booking proof is revoked and affiliate commission is reduced to zero.
8. Replay the succeeded PaymentIntent webhook after cancellation/refund and confirm the booking stays cancelled/refunded.
9. Verify provider dashboard isolation and on-site payment methods.
10. Verify EUR and RON affiliate balances and payout records remain separate.

Do not use real customer/provider data or alter existing historical test payments.

## 11. Go-live boundary

Code, GitHub CI and repository configuration can be hardened in the repository.

The following require an authorized operator in the external accounts:

- final Cloudflare route/custom-domain verification;
- production D1 inspection and application of approved pending migrations;
- Stripe webhook/dashboard verification;
- final live Stripe account configuration;
- final live payment test;
- qualified Romanian legal/accounting approval of provider-as-seller, 20% online commission/deposit set-off, affiliate commission, VAT/tax documents and consumer cancellation terms.

Live Stripe activation and production deployment are intentionally **not** part of the current launch-hardening changes.

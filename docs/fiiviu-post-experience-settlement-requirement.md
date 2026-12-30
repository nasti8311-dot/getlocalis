# FiiViu — post-experience settlement requirement

Status: owner-confirmed business rule; the held Separate Charges and Transfers implementation is in draft PR #314. Automated validation and isolated preview deployment pass; genuine Stripe Sandbox, Stripe eligibility and legal validation remain open.

## Binding settlement rule

For every new booking:
- The customer is charged 100% online at checkout.
- The provider's 80% share must **not be transferred to the provider's connected Stripe balance or paid out to the provider's bank before the experience has actually taken place**.
- The provider's 80% becomes eligible for transfer only after the experience is marked completed under an auditable completion workflow.
- The affiliate's 5% (when applicable) is also held until completion and then settled.
- FiiViu retains 20% on direct bookings or 15% on affiliate bookings, before FiiViu-paid Stripe processing fees.
- A full customer refund remains available through the exact 24-hour-before-start cutoff, inclusive. The funds must remain available to execute that refund.
- Historical bookings retain their legacy payment and settlement terms.

## Superseded Direct Charge path

The earlier provider-context Direct Charge implementation does not satisfy the confirmed hold requirement: it credits the provider's share to the connected account at payment time. That path is superseded for new bookings and is retained only for compatibility with historical bookings and regression coverage. A provider bank-payout schedule is not the same as a platform-controlled, per-booking release.

## Held SCT architecture in draft PR #314

The draft implements **Separate Charges and Transfers** for new bookings:
1. Create and capture the customer's charge on the FiiViu platform account at checkout.
2. Set `on_behalf_of` on that platform-side charge to the single provider connected account for the booking. Stripe's API/SDK documentation explicitly describes `on_behalf_of` as the way to specify the connected account as the settlement merchant for Separate Charges and Transfers. This is a settlement-merchant designation, not a guarantee that the provider is the legal seller for every legal or tax purpose.
3. Do not create any provider or affiliate transfer at checkout. Keep their shares on the platform balance while the booking is pending.
4. On confirmed completion, create an idempotent transfer for the provider's 80%.
5. On the same completion settlement, or a separately idempotent step, transfer the affiliate's 5% where applicable. Since Separate Charges and Transfers does not use `application_fee_amount`, calculate transfer amounts in integer cents and leave FiiViu's 20%/15% on the platform.
6. For eligible cancellations before the cutoff, refund the platform charge before any provider/affiliate transfer has been made.
7. If a transfer has already occurred and a later refund is approved under an exception/manual review, use an explicit recovery/reversal workflow and reconciliation; never assume the transfer can be recovered automatically.

For a normal FiiViu booking with one provider, one `on_behalf_of` account per charge matches the one-provider-per-experience model. The exact Accounts v2 Recipient configuration, platform country (Romania), provider countries, available payment methods, and FiiViu's provider-as-contractual-seller model still require confirmation with Stripe before launch. Do not imply that the parameter alone transfers legal seller, VAT, consumer-law, or dispute obligations.

## Risk and compliance implications

- With Separate Charges and Transfers, the platform charge, refunds and disputes affect FiiViu's Stripe balance. FiiViu must be able to fund refunds and dispute debits even while provider funds are held.
- The platform is responsible for negative-balance exposure and must have a contractual and operational process to recover losses from providers where legally permitted.
- Holding funds in a Stripe balance is not an escrow or safeguarded client-money arrangement. Obtain Stripe confirmation and qualified Romanian/EU legal and accounting advice on whether the proposed holding and delayed settlement model is permitted for FiiViu's actual business.
- Confirm Stripe's country, capability, settlement, transfer timing, payout and reserve requirements before implementing.
- Completion must be auditable (provider confirmation, customer confirmation or an expiry/manual-review policy). No transfer is triggered merely because the scheduled start time has passed.
- Stripe processing fees remain FiiViu's cost and must not reduce the provider's 80% or affiliate's 5%.
- Separate Charges and Transfers does not use `application_fee_amount`; FiiViu's retained margin is implemented by transferring only the provider and affiliate shares, not by creating an application fee.

## Draft implementation and automated validation (PR #314)

The new-booking checkout path is being switched from provider-context Direct Charges to platform-side Separate Charges and Transfers:
- New bookings use the distinct payment model ID `connect_sct_held_v2`; the earlier `connect_separate_charges_transfers_v1` identifier is retained for historical bookings and is not reinterpreted under the new hold rule.
- The platform creates and captures the full customer PaymentIntent.
- The provider's connected account is passed as `on_behalf_of` and as the settlement merchant; the PaymentIntent is created without a connected-account request header, `application_fee_amount`, or immediate `transfer_data`.
- Provider accounts request both Accounts v2 Merchant (`card_payments`) and Recipient (`stripe_transfers`) configurations. Readiness requires card payments, transfers and payouts to be active.
- The successful-payment webhook creates the allocation ledger in the held state. The existing provider completion endpoint records the provider confirmation only after the booked start time; only allocations marked completed and dispute-clear are eligible for the monthly provider/affiliate transfer process.
- The monthly transfer process pays the snapshotted gross 80% provider and 5% affiliate amounts. Stripe processing fees remain on FiiViu's platform balance and therefore reduce FiiViu's retained 20%/15%, not provider or affiliate shares.
- New deterministic CI tests cover the monthly transfer requests, destination accounts, source charge, idempotency keys, exact gross amounts, and the query gate for completed, dispute-clear, period-eligible allocations. The test suite and isolated preview Worker deployment both pass on the latest draft head.
- Existing direct-charge helpers remain only for compatibility/testing; the new marketplace checkout route no longer calls them.

This is a draft code path, not proof that Stripe will accept the exact Romanian platform/provider configuration. The precise combination of Accounts v2 Merchant + Recipient, `on_behalf_of`, payment methods, account countries, and transfer/payout capabilities still requires a genuine isolated Stripe Sandbox run and written Stripe confirmation where needed. The Romanian/EU holding model also requires qualified legal/accounting review.

The PR must additionally validate webhook retries, refund-before-completion, disputes, provider completion, affiliate/provider transfer idempotency, post-transfer reversals, failed transfers, reconciliation, and dashboards/emails. A scheduled start time alone must never release funds.

No production deployment, live payment, payout, or production database change is authorized by this requirement.

## References

- Stripe Separate Charges and Transfers: https://docs.stripe.com/connect/separate-charges-and-transfers
- Stripe SDK/API field documentation links `on_behalf_of` to the Separate Charges and Transfers settlement-merchant guidance: https://github.com/stripe/stripe-java/blob/master/src/main/java/com/stripe/param/ChargeCreateParams.java
- Stripe Connect charge-pattern guidance: https://docs.stripe.com/connect/charges

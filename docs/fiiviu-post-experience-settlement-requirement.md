# FiiViu — post-experience settlement requirement

Status: owner-confirmed business rule; architecture change not yet implemented.

## Binding settlement rule

For every new booking:
- The customer is charged 100% online at checkout.
- The provider's 80% share must **not be transferred to the provider's connected Stripe balance or paid out to the provider's bank before the experience has actually taken place**.
- The provider's 80% becomes eligible for transfer only after the experience is marked completed under an auditable completion workflow.
- The affiliate's 5% (when applicable) is also held until completion and then settled.
- FiiViu retains 20% on direct bookings or 15% on affiliate bookings, before FiiViu-paid Stripe processing fees.
- A full customer refund remains available through the exact 24-hour-before-start cutoff, inclusive. The funds must remain available to execute that refund.
- Historical bookings retain their legacy payment and settlement terms.

## Consequence for the current implementation

The current PR #314 Direct Charge flow creates the PaymentIntent in the provider's connected-account context. This does not satisfy the newly confirmed hold requirement by itself: the provider's share is credited to the connected account's Stripe balance at payment time, rather than being held by FiiViu until completion. A provider payout schedule is not the same as a platform-controlled, per-booking release and must not be assumed to satisfy this rule.

Do not enable provider payouts or transfers before the completion gate. Do not treat a successful card charge as experience completion.

## Candidate Connect architecture

The leading candidate is **Separate Charges and Transfers**:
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

## Implementation gate

This requirement supersedes any earlier plan wording that assumes provider funds can be credited to the connected account at checkout or that a Direct Charge alone meets the hold requirement.

Before code changes, obtain Stripe confirmation for the precise Accounts v2 + Separate Charges and Transfers + `on_behalf_of` configuration and the Romanian/EU holding model. Once confirmed, implement the full lifecycle together: checkout, payment/webhooks, booking ledger, completion state, provider and affiliate dashboards, refunds, disputes, reconciliation, notifications and tests.

No production deployment, live payment, payout, or production database change is authorized by this requirement.

## References

- Stripe Separate Charges and Transfers: https://docs.stripe.com/connect/separate-charges-and-transfers
- Stripe SDK/API field documentation links `on_behalf_of` to the Separate Charges and Transfers settlement-merchant guidance: https://github.com/stripe/stripe-java/blob/master/src/main/java/com/stripe/param/ChargeCreateParams.java
- Stripe Connect charge-pattern guidance: https://docs.stripe.com/connect/charges

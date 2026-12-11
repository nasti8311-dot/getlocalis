# FiiViu go-live decision register

This register separates repository work from decisions that require the business owner, providers, Romanian counsel or an accountant. It is not a legal opinion or a declaration that FiiViu is ready for commercial launch.

## Current verified operating assumptions

- Stripe has only been used in test/sandbox mode; Live has never been enabled.
- The active payment model is 20% online to FiiViu and 80% paid directly by the customer to the provider at the venue.
- Historical Stripe Connect settlement records are test history and must not be replayed or converted into live transfers.
- Automatic provider payouts remain disabled.
- The production Worker is deployed separately from Stripe Live activation.
- The public provider-verification gate is not to be activated until existing providers have been contacted and their status reviewed.

## Open launch gates

| Gate | Current state | Exit evidence required |
|---|---|---|
| FiiViu legal identity | Incomplete | Confirmed company name, CUI, ONRC number, registered address and VAT status from authoritative records |
| Provider trader verification | Draft implementation in PR #279 | All existing providers contacted; required fields and activity-specific evidence independently checked; each decision documented |
| Structured verification sources | Draft implementation in PR #280, stacked on #279 | Migration and UI validated; source label, public URL, check date and optional expiry captured for each decision |
| Individual reviewer identity | Not implemented | Named reviewer accounts or an equivalent independently authenticated identity; no shared-key identity claims |
| Verification retention | Not decided | Counsel-approved retention periods, review triggers, deletion/anonymisation process and owner |
| Provider contract | Draft only | Romanian counsel review of all languages and consistency with actual 20/80 flow |
| Consumer and cancellation terms | Requires legal/accounting confirmation | Actual offer-specific cancellation rules, refund responsibilities, statutory rights and customer disclosures confirmed |
| Payment and tax treatment | Requires accountant/counsel confirmation | Merchant/contracting-party, invoice issuer, VAT, fee treatment, chargebacks and customer descriptor documented |
| Stripe Live | Not configured or enabled | Separate Live account configuration, keys, webhook secret, matching public key, and explicit operator approval |
| End-to-end test | Fresh test required | New Stripe test-mode booking proves 20% online amount, 80% on-site balance, notifications, access token, cancellation/refund and no provider transfer |
| Operations and support | Requires owner sign-off | Named support owner, escalation path, refund handling, provider no-show/dispute handling and incident contact |

## Existing-provider rollout

Production inventory observed during the provider-verification work:

- 4 provider records exist.
- 3 of 4 were missing core legacy identity information (company name, CUI and legal representative).
- The verification migration and strict public gate have not been activated from PR #279.
- No provider outreach email has been sent by the development workflow.

Use docs/PROVIDER_VERIFICATION_OUTREACH_TEMPLATES.md for manually reviewed outreach. Keep a separate internal record of contact attempts and responses. Never mark non-responsive providers verified.

## Safe technical sequence

1. Review and validate PR #279 and its migration/preflight without deploying the verification gate.
2. Review PR #280 after #279 is merged or re-based onto main; run the complete CI suite and Worker Preview.
3. Establish named reviewer authentication and an approved retention policy before using the verification decision workflow operationally.
4. Contact the existing four providers individually; allow time for profile completion and evidence review.
5. Verify each provider independently. Keep incomplete, unresponsive or rejected providers unpublished if the gate is activated.
6. Obtain legal/accounting sign-off for company identity, provider terms, consumer terms, payment/tax treatment and retention.
7. Run fresh end-to-end Stripe test-mode booking and cancellation/refund checks.
8. Only after written operator approval, plan a separate Live Stripe configuration and controlled deployment.

## Change-control rules

- Do not send provider communications without explicit operator authorization.
- Do not invent company identifiers, reviewer identities, retention periods or legal conclusions.
- Do not change production D1 provider/booking/payment rows to make the checklist appear complete.
- Do not enable Stripe Live, automatic payouts, or a new Connect payment model as part of routine hardening.
- Preserve historical test payment and settlement data unless a separately approved retention plan authorizes a compliant action.

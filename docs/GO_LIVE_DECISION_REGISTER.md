# FiiViu go-live decision register

This register separates completed engineering work from decisions requiring the business owner, existing providers, Romanian counsel or an accountant. It is not a legal opinion or a declaration that FiiViu is ready for commercial launch.

## Current verified operating assumptions

- Stripe has only been used in test/sandbox mode; Live has never been enabled.
- The active payment model is 20% online to FiiViu and 80% paid directly by the customer to the provider at the venue.
- Historical Stripe Connect settlement records are test history and must not be replayed or converted into live transfers.
- Automatic provider payouts remain disabled.
- Payment return hardening (#284) is merged and deployed; this is not proof of a successful end-to-end payment.
- Current provider registration and contract snapshot/PDF use contract v1.2. Older PRs #179 (v1.1 contract) and #180 (older Romanian portal) were closed as superseded, not merged.
- The public provider-verification gate is not to be activated until existing providers have been contacted and their status reviewed.

## Open launch gates

| Gate | Current state | Exit evidence required |
|---|---|---|
| FiiViu legal identity | Incomplete in public terms | Confirmed company name, CUI, ONRC number, registered address, activity codes, required authorisations and VAT status from authoritative records; publish complete disclosures |
| Provider trader verification | Draft implementation in PR #279 | Counsel confirms applicable data requirements; all existing providers contacted; required fields/evidence independently checked; each decision documented |
| Structured verification sources | Draft implementation in PR #280, stacked on #279 | Rebase onto current main; migrations and UI validated; source label, public URL, check date and optional expiry captured for each decision |
| DSA applicability and evidence | Legal assessment outstanding | Written Article 29 applicability/exemption assessment; if Article 30 applies, resolve identity/e-ID and payment-account collection, best-efforts checks, public trader information and retention/deletion requirements |
| Individual reviewer identity | Not implemented | Named reviewer accounts or equivalent independently authenticated identity; no shared-key identity claims |
| Verification retention | Not decided | Counsel-approved retention periods, review triggers, deletion/anonymisation process and owner |
| Provider contract v1.2 | Draft only | Romanian counsel review of all languages and consistency with actual 20/80 flow; controlling language confirmed |
| Consumer and cancellation terms | Requires legal/accounting confirmation | Trader identity, ranking, responsibility split, price/payment disclosures, cancellation/refund rules and statutory rights confirmed |
| Payment and tax treatment | Requires accountant/counsel confirmation | Contracting parties, merchant/collection role, invoice issuer, VAT, commission treatment, chargebacks and customer descriptor documented |
| Stripe test-mode end-to-end | Not completed | Isolated test proves 20% online amount, 80% on-site balance, supported payment method/redirect, notifications, access token, cancellation/refund and no provider transfer; confirm Worker uses test key and correct Stripe account |
| Stripe Live | Not configured or enabled | Separate Live account configuration, keys, webhook secret, matching public key, and explicit operator approval |
| Operations and support | Requires owner sign-off | Named support owner, escalation path, refund handling, provider no-show/dispute handling and incident contact |

## Existing-provider rollout

Production inventory observed during the provider-verification work:

- 4 provider records exist.
- 3 of 4 were missing core legacy identity information (company name, CUI and legal representative).
- The verification migration and strict public gate have not been activated from PR #279/#280.
- No provider outreach email has been sent by the development workflow.

Use docs/PROVIDER_VERIFICATION_OUTREACH_TEMPLATES.md for manually reviewed outreach. Keep a separate internal record of contact attempts and responses. Never mark non-responsive providers verified.

## Safe technical sequence

1. Rebase PR #279 and its dependent PR #280 onto current main; run complete CI and Worker Preview, but do not deploy the strict gate.
2. Resolve reviewer-specific authentication and retention policy before using the verification decision workflow operationally.
3. Contact the existing four providers individually; allow time for profile completion and evidence review.
4. Verify each provider independently. Keep incomplete, unresponsive or rejected providers unpublished if the gate is activated.
5. Obtain written legal/accounting sign-off using docs/LEGAL_REVIEW_BRIEF_PROVIDER_TERMS_V1_2.md.
6. Confirm the production Worker's Stripe mode/account without disclosing secrets, then run a fresh isolated Stripe test-mode checkout, redirect, cancellation and refund test. Do not contaminate live customer data or send customer-facing emails during the test.
7. Only after written operator approval, plan a separate Live Stripe configuration and controlled deployment.

## Change-control rules

- Do not send provider communications without explicit operator authorization.
- Do not invent company identifiers, reviewer identities, retention periods or legal conclusions.
- Do not change production D1 provider/booking/payment rows to make the checklist appear complete.
- Do not enable Stripe Live, automatic payouts, or a new Connect payment model as part of routine hardening.
- Preserve historical test payment and settlement data unless a separately approved retention plan authorizes a compliant action.

## Romania commercial-launch legal remediation

A detailed page-by-page and law-by-law remediation register is maintained in [docs/ROMANIA_COMMERCIAL_LAUNCH_LEGAL_REGISTER.md](./ROMANIA_COMMERCIAL_LAUNCH_LEGAL_REGISTER.md). It covers Romanian e-commerce/consumer disclosures, OUG 34/2014 checkout and withdrawal requirements, ANPC Order 225/2023 placement, P2B, DSA/ANCOM, GDPR/cookies, DAC7, VAT/RO e-Factura, payment-services classification, affiliate terms and Bucharest company/activity requirements.

This register is a working issue list, not legal or tax sign-off. Commercial launch remains blocked until applicable gates have written evidence. Synthetic test providers are excluded from real trader verification and must not be presented as real businesses.

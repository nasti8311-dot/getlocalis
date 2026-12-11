# FiiViu go-live decision register

This register separates completed engineering work from decisions requiring the business owner, Romanian counsel or an accountant. All currently seeded provider records are synthetic/fantasy test data, not real businesses. No provider verification or outreach is required for these records; the draft public catalogue gate hides them and refuses to present them as verified businesses. This is not a legal opinion or a declaration that FiiViu is ready for commercial launch.

## Current verified operating assumptions

- Stripe has only been used in test/sandbox mode; Live has never been enabled.
- The active payment model is 20% online to FiiViu and 80% paid directly by the customer to the provider at the venue.
- Historical Stripe Connect settlement records are test history and must not be replayed or converted into live transfers.
- Automatic provider payouts remain disabled.
- Payment return hardening (#284) is merged and deployed; this is not proof of a successful end-to-end payment.
- Current provider registration and contract snapshot/PDF use contract v1.2. Older PRs #179 (v1.1 contract) and #180 (older Romanian portal) were closed as superseded, not merged.
- All currently seeded providers are synthetic test records. Do not contact, verify, or present them as real traders. A real-provider verification process is a future gate only when actual businesses are onboarded.

## Open launch gates

| Gate | Current state | Exit evidence required |
|---|---|---|
| FiiViu legal identity | Incomplete in public terms | Confirmed company name, CUI, ONRC number, registered address, activity codes, required authorisations and VAT status from authoritative records; publish complete disclosures |
| Real-provider trader verification | Not required for current synthetic providers; provider verification workflow is now included in draft PR #288 and remains unmerged/unpublished | Before onboarding actual businesses, counsel determines applicable DSA/consumer-law requirements; required fields, independent checks, reviewer identity, public disclosure and retention are approved. Synthetic records are excluded. |
| Structured verification sources | Proposed in draft PR #286; not deployed | Only implement/use for real businesses if counsel confirms the required scope; do not collect evidence from synthetic records. |
| DSA applicability and evidence | Legal assessment outstanding | Written Article 29 applicability/exemption assessment; if Article 30 applies, resolve identity/e-ID and payment-account collection, best-efforts checks, public trader information and retention/deletion requirements |
| Individual reviewer identity | Not implemented | Named reviewer accounts or equivalent independently authenticated identity; no shared-key identity claims |
| Verification retention | Not decided | Counsel-approved retention periods, review triggers, deletion/anonymisation process and owner |
| Provider contract v1.2 | Draft only | Romanian counsel review of all languages and consistency with actual 20/80 flow; controlling language confirmed |
| Consumer and cancellation terms | Requires legal/accounting confirmation | Trader identity, ranking, responsibility split, price/payment disclosures, cancellation/refund rules and statutory rights confirmed |
| Payment and tax treatment | Requires accountant/counsel confirmation | Contracting parties, merchant/collection role, invoice issuer, VAT, commission treatment, chargebacks and customer descriptor documented |
| Stripe test-mode end-to-end | Not completed | Isolated test proves 20% online amount, 80% on-site balance, supported payment method/redirect, notifications, access token, cancellation/refund and no provider transfer; confirm Worker uses test key and correct Stripe account |
| Stripe Live | Not configured or enabled | Separate Live account configuration, keys, webhook secret, matching public key, and explicit operator approval |
| Operations and support | Requires owner sign-off | Named support owner, escalation path, refund handling, provider no-show/dispute handling and incident contact |

## Synthetic provider test data

The four provider records previously counted in production are synthetic/fantasy test records, not real businesses. The earlier observation that three records lacked core identity fields describes test data only; it is not a real-provider compliance gap. No outreach, identity checks, or verification decisions are required for these records. The verification migration and strict gate remain unmerged/unactivated. Do not display these records as verified real businesses or use them for real bookings/payments.

Before the first actual provider is onboarded, approve the required legal fields, evidence sources, reviewer identity, retention/deletion rules and publication gate. Use the outreach templates only if real-provider contact is later expressly authorised.

## Safe technical sequence

1. Keep PR #286 in draft until its applicability and effects on real-provider onboarding are approved; do not deploy it against synthetic test data.
2. Resolve reviewer-specific authentication and retention policy before any real-provider verification workflow is used.
3. No outreach or verification is needed for the current synthetic providers.
4. Before real providers are introduced, approve the exact legal requirements, evidence checks, public trader information and publication controls.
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

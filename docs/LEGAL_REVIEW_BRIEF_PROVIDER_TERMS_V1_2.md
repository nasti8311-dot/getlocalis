# External legal and accounting review brief — provider terms v1.2

**Purpose:** obtain written Romanian legal and accounting review before commercial provider onboarding and activation of any real-provider trader-verification process. All currently seeded providers are synthetic test data; no verification, outreach or identity collection is required for them. This is a question list and evidence pack, not a legal opinion or a statement of compliance.

**Current technical source of truth:** use the current `main` branch, not the historical commit cited in earlier drafts. For the broader Romanian commercial-launch review, see [`ROMANIA_COMMERCIAL_LAUNCH_LEGAL_REGISTER.md`](./ROMANIA_COMMERCIAL_LAUNCH_LEGAL_REGISTER.md). The provider registration page currently references contract v1.2; the Worker stores a versioned acceptance snapshot and generates a v1.2 PDF. Older PRs #179 (v1.1 terms) and #180 (older Romanian portal) were closed as superseded; neither was merged.

## 1. Business and platform facts to confirm

- Operator / contracting entity: FiiViu S.R.L. — legal name, CUI, ONRC registration number, registered office, contact details, VAT status, activity codes and any required authorisations must be confirmed from official company records.
- Platform role: FiiViu markets and intermediates experiences; the provider supplies the experience and contracts directly with the customer for on-site performance. Counsel must confirm that this description matches the actual customer journey, invoices, payment flows and operational conduct.
- Payment split: customer pays 20% online to FiiViu; customer pays the remaining 80% directly to the provider at the venue, cash and/or card according to the offer. FiiViu does not collect or transfer the 80%. The current implementation is not a Connect marketplace payout flow.
- Provider fee: the current commercial statement is that the 20% online amount is FiiViu's full intermediation commission, with no additional separate provider commission or subscription fee. Confirm legal, tax and accounting treatment.
- Stripe has only been used in test mode; Live has never been enabled. Automatic provider payouts remain disabled.

## 2. Legal questions requiring written advice

### A. Romanian company disclosures and e-commerce information

Review the completeness and placement of the operator's legal identity disclosures under Romanian e-commerce and consumer-information rules, including:
- Law 365/2002, especially Article 5 (provider identity and contact information, registration and tax details, authorisation details where applicable, tariffs and VAT presentation).
- ANPC Order 225/2023 (online-operator information including legal name, unique registration code, register number/activity, business address and required authorisations/licences).

The current provider terms still contain blank company-detail placeholders. Do not publish or treat these as complete until populated from authoritative company records and reviewed.

### B. Marketplace / trader traceability and DSA applicability

Please determine whether FiiViu qualifies as a micro or small enterprise and whether the exemption in Article 29 of Regulation (EU) 2022/2065 (DSA) applies to the relevant Chapter III, Section 4 obligations. Do not assume the exemption without a documented assessment.

If DSA Article 30 applies, assess the implementation against the required trader information, including (where applicable) trader name, address, telephone and email; identity document or equivalent electronic identification; payment-account details; trade-register details; and trader self-certification. Article 30 also requires best-efforts reliability/completeness checks, clear public presentation of specified trader information, and secure retention for six months after the trader relationship ends followed by deletion.

**Draft-only design gap to resolve before real-provider onboarding:** PR #286 proposes collecting company name, CUI, legal representative, registered address, postcode, city/country, business phone, Trade Register number, optional VAT and self-certification, plus public source references and check dates. That PR remains unmerged and is not the deployed production workflow. It does not collect an identity document/e-ID or provider payment-account detail. Counsel must decide whether any such data is legally required for FiiViu and whether an exemption applies; if required, design a secure, minimised process. A public source URL alone is not proof of verification; the reviewer must inspect the source independently.

Also assess DSA Article 31 (compliance by design), Article 20/21 complaint handling and Article 16 notice-and-action requirements to the extent applicable to FiiViu.

### C. Consumer-facing marketplace and distance-contract disclosures

Review Directive 2011/83/EU as amended, especially Articles 6, 6a and 8, and Romanian implementing rules:
- whether each provider is clearly identified as a trader;
- how FiiViu and the provider divide contractual responsibilities;
- the ranking parameters and their relative importance;
- pre-contractual information, full price and the 20/80 split;
- the final order control clearly acknowledging the payment obligation;
- language, durable-medium confirmation and correction of input errors;
- whether any withdrawal-right exception applies to dated leisure activities and how it must be disclosed.

Confirm that the customer-facing terms, booking confirmation, cancellation UI, checkout summary, receipts and provider terms all describe the same legal and payment model.

### D. Contracting parties, 20/80 commission, VAT and accounting

Please give a written opinion on:
- who contracts with the customer for the experience and who is merchant of record for the 20% online charge;
- whether the 20% is a platform commission, advance, deposit or another legal/tax category in this precise arrangement;
- who invoices/receipts the customer for the 20% and the 80%, and which entity accounts for VAT on each amount;
- how FiiViu recognises revenue, handles refunds, chargebacks, disputes and provider cancellations;
- whether customer statements, Stripe descriptors, invoice wording and terms are consistent;
- whether cash/card collection at the venue creates additional provider or platform obligations.

No legacy Stripe Connect settlement record should be treated as a live payout obligation: historic activity was test-only.

### E. Provider contract v1.2 and operational terms

Review all three language versions (Romanian, German, English) for:
- legal consistency and a controlling-language clause;
- exact 20/80 payment mechanics, fees, VAT and receipts;
- cancellations, no-shows, provider cancellation, refunds and chargebacks;
- performance, safety, permits, qualifications and insurance;
- complaints, suspension, termination and appeals;
- ranking, visibility and any platform discretion;
- liability, indemnity, governing law and jurisdiction;
- electronic acceptance, contract snapshot, PDF delivery and evidence fields.

Confirm that the v1.2 PDF snapshot accurately reflects the version shown at the time of acceptance and that the acceptance method is enforceable.

### F. Privacy, security and retention

Review controller/processor roles, privacy notices, data minimisation, lawful bases, data-subject rights, processor agreements, international transfers, and retention for:
- provider identity and trader-verification evidence;
- source URLs, reviewer notes and verification events;
- contract acceptance evidence (timestamp, IP, user-agent, hash and PDF);
- booking, payment, refund and customer-support records.

Set an approved retention schedule, deletion/anonymisation process, legal-hold exceptions and a named operational owner. The current verification SOP explicitly leaves retention and named reviewer identity unresolved.

## 3. Evidence and technical implementation already present

- Current production payment model is 20% online to FiiViu / 80% directly to provider at venue.
- Stripe Live has never been enabled; payout automation is guarded off.
- Provider registration currently presents contract v1.2 and stores an acceptance snapshot/PDF.
- The four provider records in the last production inventory are synthetic/fantasy test records; three lacked legacy identity fields because they are test data. No provider outreach was sent, and none is required for these records.
- The strict trader-verification work remains unmerged/draft. All current providers are synthetic test records, so there is no existing-provider outreach or verification to perform. Before onboarding actual providers, approve the legal basis, required fields, review process and public disclosure; do not activate a strict gate against synthetic records.
- The verification workflow currently has shared-admin identity limitations and no approved retention schedule.
- Payment return hardening is merged and deployed (#284), but no full end-to-end Stripe test-mode checkout, Revolut Pay redirect, cancellation or refund cycle has yet been confirmed.
- The Stripe connector currently exposes a single Sandbox account; its list operation returned no PaymentIntents or active payment-method configurations. This connector account has not been proven to be the same account used by the production Worker. A proper test must first establish the Worker key's mode/account without exposing the secret.

## 4. Decisions and evidence requested from counsel/accountant

Please return a written response with:
1. Approved description of FiiViu's role and contracting parties.
2. Confirmed company disclosure fields and exact legal wording.
3. DSA applicability analysis, including Article 29 exemption conclusion and Article 30 data requirements.
4. Approved provider and consumer terms (RO/DE/EN), including controlling language.
5. Written tax/accounting treatment of the 20% and 80% amounts, VAT and invoicing.
6. Approved verification evidence requirements and retention/deletion schedule.
7. Required customer-facing disclosures and checkout wording.
8. Any required changes before public registration, provider listing or paid checkout can be enabled.

## 5. Primary references for counsel

- [Digital Services Act — Regulation (EU) 2022/2065, EUR-Lex](https://eur-lex.europa.eu/eli/reg/2022/2065/oj) — especially Articles 16, 20, 21, 29, 30 and 31.
- [Consumer Rights Directive — Directive 2011/83/EU, EUR-Lex](https://eur-lex.europa.eu/eli/dir/2011/83/oj) — especially Articles 6, 6a, 8 and 16.
- [Romanian Law 365/2002 — e-commerce, official ADR PDF](https://www.adr.gov.ro/wp-content/uploads/2024/03/site_PCUe_LEGE-nr.-365-din-7-iunie-2002.pdf) — especially Article 5.
- [ANPC Order 225/2023 — official text in the EU TRIS system](https://technical-regulation-information-system.ec.europa.eu/et/notification/24201/text/F/RO).

## 6. Release rule

No commercial launch, real-provider registration, strict trader-verification gate activation or Stripe Live enablement based solely on this brief. Require written legal/accounting sign-off, completed company disclosures, an approved real-provider onboarding and verification process (only when real providers are introduced), named reviewer identity, retention approval, and a successful isolated Stripe test-mode end-to-end run first.

## Additional mandatory Romanian commercial-launch review

The provider-terms review must be read together with [the full Romania commercial-launch legal remediation register](./ROMANIA_COMMERCIAL_LAUNCH_LEGAL_REGISTER.md). In particular, counsel/accountant must also review OUG 34/2014 Art. 6^1 marketplace disclosures and Art. 8 checkout button/confirmation, ANPC Order 225/2023 placement, P2B Regulation (EU) 2019/1150, DSA Regulation (EU) 2022/2065 and Law 50/2024, GDPR/cookies, DAC7 under Law 207/2015 Art. 291^5 as amended by OG 16/2023, VAT/RO e-Factura, Law 209/2019 payment-services classification and the affiliate tax/invoice flow.

Do not treat this brief or the register as a legal opinion. No real-provider verification is required for synthetic test providers. The strict public verification gate must not be activated against test data or before the real-provider onboarding policy is approved.

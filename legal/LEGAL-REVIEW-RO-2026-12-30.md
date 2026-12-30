# FiiViu – Romanian legal review and launch blockers

**Review date:** 30 December 2026  
**Reviewed branch:** `fix/20-80-finalization-terminal-bookings`  
**Status:** Internal issue-spotting memo only. Not a legal opinion, not an accountant's opinion, and not approval to publish or trade.

## 1. Executive conclusion

The current legal pages are **not ready for commercial publication or live customer payments**. The principal blocker is not a missing paragraph: the legal operator has not yet been incorporated, and the legal/tax character of the 20/80 payment flow has not been confirmed.

The code currently creates a Stripe PaymentIntent on FiiViu's own Stripe platform account for 20% of the booking total. It does not create a Connect transfer to a provider, an application fee, or a connected-account charge. The remaining 80% is paid by the customer directly to the provider and is not collected or paid out by FiiViu.

For the purposes of drafting, the most coherent description of that technical flow is:
- 20%: a payment to FiiViu for a clearly defined FiiViu platform/intermediation service;
- 80%: the amount payable by the customer directly to the independent experience provider;
- affiliate share: 5 percentage points of the total booking value, paid out of FiiViu's 20% receipt; FiiViu retains 15 percentage points.

This is only a **working legal hypothesis**. It must not be published as a settled legal or tax conclusion until Romanian counsel and a Romanian tax accountant confirm the contract chain, invoicing, VAT and payment-services treatment. The existing provider terms also use the word “commission”, which could imply a different contractual and tax relationship.

## 2. Scope and material reviewed

Source-level review of the legal folder on the branch named above:
- `legal/impressum.html`
- `legal/termeni-si-conditii.html`
- `legal/anulare-si-rambursare.html`
- `legal/politica-de-confidentialitate.html`
- `legal/politica-cookie.html`
- `legal/termeni-furnizori.html`
- `legal/anbieter-bedingungen.html`
- `legal/termeni-afiliere.html`
- `legal/affiliate-bedingungen.html`
- `legal/index.html`
- `legal/README.md`
- `legal/UNTERNEHMENSDATEN-CHECKLISTE.md`

The review compared the written terms with the current 20/80 Stripe implementation and affiliate calculation described in the application. It did not constitute a penetration test, a full browser/network capture, a review of every production page or every provider's offer, nor verification of processor contracts, company records, tax registrations or Stripe legal configuration.

## 3. Critical launch blockers

### P0 – No registered operator / missing mandatory identity data

The company is not yet registered. The legal notice and several policies intentionally contain placeholders such as:
- `{{LEGAL_ENTITY_NAME_AND_LEGAL_FORM}}`
- `{{REGISTERED_OFFICE_ADDRESS}}`
- CUI / tax identifier
- ONRC Trade Register number
- VAT status / VAT number where applicable

These must remain placeholders internally until official documents exist. They must not be guessed or replaced with fictional details. A public marketplace accepting orders or payments without a correctly identified contracting operator creates a fundamental disclosure and contracting problem.

**Action:** Do not activate public commercial bookings, live payments, affiliate payouts or provider onboarding until the operator is registered and all official identity data are populated consistently.

### P0 – The 20% payment has more than one legal description

The technical flow is a direct platform charge to FiiViu. The customer terms describe 20% paid online to FiiViu and 80% paid directly to the provider. Provider terms describe the same 20% as FiiViu's “full intermediation commission”, while the affiliate terms calculate 5% against the full booking value rather than only the online amount.

The documents must not simultaneously imply, without a clearly defined contractual chain, that the 20% is:
1. an advance/deposit paid on the provider's service price;
2. a commission owed by the provider to FiiViu;
3. a separate FiiViu service fee paid by the customer; and
4. money collected by FiiViu on behalf of the provider.

Those models have different implications for the customer contract, provider contract, invoice issuer, VAT treatment, refunds and potentially payment-services regulation.

**Action for Romanian counsel and accountant:** confirm in writing which party contracts with the customer for the 20% service, who owes the fee, whether the 20% is included in or additional to the advertised total, who invoices the 20% and 80%, VAT treatment, e-Factura obligations, and the exact refund/cancellation accounting. Then use one consistent label and contract structure in every language and checkout screen.

### P0 – Payment-services analysis under Law 209/2019

Law 209/2019 contains a limited commercial-agent exclusion (Article 4(1)(b)) for an agent authorised to negotiate or conclude the sale/purchase on behalf of the payer **or** payee, not both. A marketplace acting for both sides should not assume it qualifies. Equally, a genuine fee paid to FiiViu for FiiViu's own service is not automatically the same as collecting provider funds.

**Action:** counsel must map the actual funds flow and contractual agency roles against Law 209/2019. Do not rely on the commercial-agent exclusion without a fact-specific written opinion. Stripe's involvement does not by itself resolve FiiViu's regulatory status.

### P0 – 24-hour cancellation and retention of the online 20%

The AGB and cancellation page state that a customer cancellation at least 24 hours before the experience triggers a full refund of the 20%; a later cancellation or no-show generally does not. Provider cancellation triggers a full refund of the online amount.

OUG 34/2014 Article 16(1)(l) can exclude the statutory withdrawal right for certain leisure services where a specific date or period is agreed. It is not a blanket exception for every listing, and it does not automatically settle the legal treatment of FiiViu's separate intermediation/platform service. Retaining the 20% may also be assessed under general consumer fairness, transparency and proportionality rules, depending on what the payment legally buys and whether the service was performed.

**Action:** counsel must classify each service category and separately analyse the FiiViu platform service. The checkout must state the applicable rule before payment and must not suggest that the 24-hour policy overrides mandatory rights. Define how provider cancellation, unsafe conditions, weather, customer no-show, partial performance and exceptional circumstances are handled.

### P0 – Provider and consumer contract chain

The customer AGB say the experience contract is between customer and provider where FiiViu acts only as intermediary. The provider terms say the 20% is FiiViu's full intermediation commission and the 80% is paid directly by the customer to the provider. This can be made coherent only if the documents clearly identify:
- the provider as the seller/service provider for the experience;
- FiiViu as the provider of a separate platform/intermediation service, if that is the confirmed model;
- the party responsible for the 20% service and the party responsible for the 80% experience;
- who handles complaints, statutory refunds, safety and performance obligations.

**Action:** produce one transaction diagram and contract matrix, then align the AGB, provider terms, cancellation page, booking summary, receipt/invoice templates and email wording.

## 4. Important consumer / marketplace requirements

### Pre-contract information and trader status

Before the customer commits to payment, the offer and checkout should clearly show at least:
- the legal identity and contact details of the relevant trader/provider;
- whether the provider is a trader or a private/non-trader, where applicable;
- who is contractually responsible for performance and consumer rights;
- the main characteristics, date/time, participant count, total price and exact 20/80 split;
- the payment recipient for each part and accepted payment methods;
- cancellation, refund and any applicable withdrawal exception;
- the principal ranking parameters and whether a placement is paid/promoted;
- how responsibilities are allocated between FiiViu and the provider.

Relevant framework includes OUG 34/2014 (especially Article 6), Law 365/2002 (Article 5), OUG 58/2022 and the consumer-law amendments concerning online marketplaces.

### Trader traceability and DSA

The Digital Services Act includes trader traceability duties for online platforms in Article 30, with a micro/small-enterprise exemption in Article 29 for the relevant Section 4 duties (unless the platform is a VLOP). That exemption must not be confused with the separate consumer marketplace disclosures under Romanian consumer law.

**Action:** collect and verify provider identity, contact, registration and payment-account details as appropriate; display trader/non-trader status and consumer-rights implications; maintain a documented verification process. Counsel should confirm which DSA obligations apply to FiiViu's exact hosting/intermediation features and whether ANCOM notification/reporting applies under Romanian Law 50/2024 and the relevant ANCOM procedure.

### Consumer complaints / ADR

The AGB currently refer generally to official ANPC channels. Counsel should confirm the correct Romanian SAL/ADR information and the required presentation on the website. Do not add an obsolete EU ODR platform link: the EU ODR platform was discontinued on 20 July 2025. No ODR link was found in the reviewed legal pages.

## 5. Affiliate programme

The affiliate agreement currently describes a 5% commission calculated on the full booking value, not just the 20% online amount. This is economically consistent with paying the affiliate 5 percentage points out of FiiViu's 20 percentage points, leaving 15 percentage points for FiiViu, **only if** the underlying 20% is confirmed as FiiViu's own revenue and the accounting treatment supports it.

Open points:
- define whether the 5% base is gross or net of VAT, discounts, taxes and other price components;
- define the exact effect of full/partial refunds, customer cancellations inside 24 hours, provider cancellations and no-shows;
- define treatment where the customer pays the 80% offline and disputes/refunds that amount directly with the provider;
- define invoice/tax-document requirements for affiliate partners and withholding/reporting, where applicable;
- define when commission is earned versus merely held, and the manual payout timetable.

**Action:** accountant and counsel to approve the commission base and tax treatment before the affiliate programme is activated. Do not promise or pay affiliate commissions on a legal/tax assumption.

## 6. GDPR and privacy notice

The privacy notice has DE/EN/RO content and identifies categories of data, Stripe, Cloudflare, email providers, partner attribution, external resources, retention, rights and international transfers. It still identifies the controller through company placeholders and uses general statements that require verification against the real configuration.

Before launch:
- identify the actual controller and its registered contact details;
- map each processing purpose to an Article 6 GDPR legal basis;
- document controller/processor or independent-controller roles for providers, Stripe, Cloudflare and the actual email service;
- verify processor agreements, subprocessors, transfer locations and Chapter V transfer safeguards;
- set concrete retention periods by data category rather than broad or indefinite wording;
- explain data sharing with providers and affiliates precisely;
- verify rights/contact and complaint information, including the competent supervisory authority;
- ensure booking, support and partner workflows match the published notice.

A privacy notice cannot substitute for processor agreements, a record of processing, security controls or any required DPIA.

## 7. Cookies and third-party resources

The cookie notice describes a consent manager, a six-month preference period, optional statistics/marketing categories, third-party CDN resources and delayed loading of Stripe.js. It also says optional trackers are currently absent from the homepage.

This is a statement about implementation that must be tested, not assumed. External CDN/image requests may transmit IP and browser data even where no cookie is set. The ePrivacy/cookie consent question and the GDPR lawful-basis/transparency question are related but not identical.

**Action:** run a clean-browser network/storage test on first visit, after rejecting optional cookies, after accepting only statistics, and after changing preferences. Verify that no non-essential storage or tracking runs before consent, that withdrawal is as easy as consent, and that actual third-party requests match the notice. Prefer self-hosting public assets where practical.

## 8. Other scope checks

- **DAC7:** determine whether FiiViu is a “platform operator” facilitating relevant personal services and whether due diligence/reporting duties apply to providers. Do not assume the experience category is automatically outside scope.
- **Package travel:** if offers combine qualifying travel services (for example accommodation/transport and experiences) into packages or linked travel arrangements, assess Romanian OG 2/2018 and related rules. A standalone experience listing does not automatically trigger package-travel rules.
- **Accessibility:** assess Law 232/2022 and the European Accessibility Act for the service and company size. Any microenterprise exemption for service providers must be checked against the actual legal entity and service.
- **Language consistency:** Romanian should be the controlling customer-facing version for the Romanian market, with German and English versions materially equivalent. Legal translation should be checked by a competent Romanian legal translator/counsel.
- **Duplicate affiliate pages:** `termeni-afiliere.html` and `affiliate-bedingungen.html` are separate files. Confirm which one is linked from the public affiliate workflow and avoid maintaining divergent duplicate contract texts.

## 9. Document-by-document result

| Document | Source-level result | Required action |
|---|---|---|
| Impressum | Contains unresolved company identity placeholders; DE/EN/RO variants are not perfectly symmetrical in address fields. | Keep non-public until incorporation; populate all mandatory company details from official records. |
| AGB | Contains 18 sections in DE/EN/RO and describes 20/80, ranking, cancellations, withdrawal and refunds. | Confirm the legal model and fee characterization; strengthen marketplace/trader disclosures and exact checkout allocation. |
| Cancellation/refund | Romanian page explains 20/80 and 24-hour rule, provider cancellation, no-show and fixed-date leisure exception. | Counsel to validate enforceability and distinguish the platform service from the experience contract. |
| Provider terms | DE/EN/RO versions; describe 20% as FiiViu's full intermediation commission and 80% paid directly to provider. | Align “commission” with customer-facing fee model; add tax documents, provider refund/no-show and complaint handling. |
| Affiliate terms | DE/EN/RO versions; 5% calculated on full booking value; payout manual after a hold. | Confirm net/gross basis, offline 80% cases, cancellation/refund clawbacks, invoicing and tax. |
| Privacy | DE/EN/RO sections exist; controller identity is placeholder-based and provider/vendor processing is described generally. | Complete controller details and verify all real purposes, vendors, retention, transfer safeguards and rights. |
| Cookie policy | DE/EN/RO versions; describes localStorage consent and third-party resource loading. | Validate with browser/network tests; make actual consent behaviour match the policy. |
| Legal index | Romanian index links to main customer-facing documents. | Ensure all relevant provider/affiliate terms are linked at the point of onboarding and acceptance. |

## 10. Romanian counsel / accountant questions – approval checklist

Obtain written answers to all of the following before commercial launch:

1. Is the proposed split legally a customer-paid FiiViu platform/intermediation fee of 20% plus a provider service price of 80%, or is FiiViu collecting an advance/commission on the provider's behalf?
2. Which party is the seller/contracting party for each part of the price, and how must this be displayed in the offer, checkout and receipt?
3. Who issues invoices/receipts for the 20% and the 80%; what VAT rate/exemption applies; what e-Factura/reporting obligations apply?
4. Does the exact arrangement fall within any exclusion or authorisation requirement under Law 209/2019? Is the commercial-agent exclusion unavailable because FiiViu acts for both parties?
5. How do OUG 34/2014 Article 16(1)(l) fixed-date leisure exceptions apply to each experience category, and what rights apply to FiiViu's separate service?
6. Are the 24-hour cancellation/no-show retention rules enforceable and proportionate for the platform fee and for each provider service?
7. What provider verification, trader-status, ranking and responsibility disclosures are required under Law 365/2002, OUG 58/2022, Law 363/2007 and the DSA?
8. Does FiiViu need ANCOM notification/reporting under Law 50/2024 and the applicable procedure?
9. Does DAC7 apply to the personal services facilitated by the platform, and what due diligence/reporting process is required?
10. Do any listing or bundle types trigger OG 2/2018 package-travel rules?
11. What tax/invoicing/withholding treatment applies to affiliate commissions, including individual partners?
12. Are GDPR roles, processor contracts, international transfers, cookies and retention periods correctly documented for the actual vendors and data flows?

## 11. Primary legal sources to check in their consolidated form

- OUG 34/2014 – consumer rights in contracts with professionals: https://legislatie.just.ro/Public/DetaliiDocument/157450
- Law 209/2019 – payment services: https://legislatie.just.ro/Public/DetaliiDocument/215925
- Law 365/2002 – electronic commerce: https://legislatie.just.ro/Public/DetaliiDocument/35777
- OUG 58/2022 – amendments affecting online marketplaces and consumer protection: https://legislatie.just.ro/
- Law 363/2007 – unfair commercial practices: https://legislatie.just.ro/Public/DetaliiDocument/87282
- DSA, Regulation (EU) 2022/2065: https://eur-lex.europa.eu/eli/reg/2022/2065/oj
- GDPR, Regulation (EU) 2016/679: https://eur-lex.europa.eu/eli/reg/2016/679/oj
- EU Consumer Rights Directive 2011/83/EU as amended: https://eur-lex.europa.eu/eli/dir/2011/83/oj
- Romanian Fiscal Code, Law 227/2015: https://legislatie.just.ro/

**Important:** verify the current consolidated versions and implementing rules at the date of launch. The links above are starting points, not a substitute for checking amendments, ANPC/ANCOM decisions or the company's actual circumstances.

## 12. Launch decision

**Current decision: NO-GO for public commercial launch and live payments.**

The website can remain in preview/test mode. Do not remove the Stripe test-mode restriction, publish legal pages as final, accept real customer money, pay affiliates, or onboard providers under these drafts until:
1. the company exists and official data are inserted;
2. Romanian counsel signs off on the 20/80 contract and consumer model;
3. a Romanian accountant signs off on invoicing, VAT, e-Factura and affiliate accounting;
4. the legal texts and checkout are aligned in all languages;
5. the actual GDPR/cookie configuration has been tested and documented.


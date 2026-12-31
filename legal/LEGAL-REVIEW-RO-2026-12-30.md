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
| AGB | German, English and Romanian customer terms now contain substantive sections covering the platform role, provider identity, ranking, 20/80 payment allocation, cancellations, withdrawal rights, refunds, liability and governing law. | Review final language against the exact Romanian legal implementation and confirm consumer checkout disclosures before live use. |
| Cancellation/refund | Romanian page explains 20/80 and 24-hour rule, provider cancellation, no-show and fixed-date leisure exception. | Counsel to validate enforceability and distinguish the platform service from the experience contract. |
| Provider terms | German, English and Romanian provider terms now cover provider accounts, listing duties, bookings, cancellations, direct 80% collection, 20% FiiViu platform fee, DAC7 cooperation, data protection and termination. | Review language and enforceability against the actual provider onboarding flow; no real providers are onboarded yet. |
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



## 13. Independent legal classification after further primary-source research (30 December 2026)

This section records the strongest conclusion available from the current product design and the cited Romanian/EU rules. It is not a request that the founder decide the legal model.

### 13.1 Recommended structure: FiiViu customer-paid platform service fee (Model A)

The current branch and provider contract v1.3 now express the intended commercial structure consistently:
- FiiViu receives 20% of the displayed total through a Stripe PaymentIntent on its own platform account as consideration for FiiViu's own platform/intermediation service.
- The customer pays the remaining 80% of the displayed total directly to the provider at the venue. FiiViu neither receives, holds nor transfers that amount.
- The customer terms, provider terms, cancellation policy and provider contract v1.3 state that the 20% is the customer's fee for FiiViu's own service, not an advance/deposit collected for the provider and not provider money.
- The provider has no separate 20% payment obligation to FiiViu. The 20% is included in, not added on top of, the displayed total.

This is the most internally consistent construction for the current technical flow. The provider-facing phrase “commission” has been removed from the operative v1.3 payment explanation; historical v1.2 acceptance records remain unchanged and retain their original contract wording. Before launch, the same allocation must also be reflected in the actual receipt/invoice templates, checkout display and accounting entries, not only in the legal documents.
### 13.2 Payment-services conclusion

Law 209/2019 Article 4(1)(b) excludes a commercial-agent payment arrangement only where the agent is authorised to act solely for the payer or solely for the payee. FiiViu should not rely on that exclusion for a dual-sided marketplace arrangement.

However, if the 20% is genuinely consideration owed to FiiViu for its own platform service, the Stripe charge is payment to FiiViu as payee for its own service, not collection or transmission of provider funds. The 80% is paid directly by customer to provider and is outside FiiViu's payment flow. On those facts, the current direct Stripe PaymentIntent design is conceptually consistent and Connect is not required merely to route the 20%/80% split. If the contracts or real conduct instead make FiiViu a collector for the provider, this conclusion changes; the code must not be used to disguise that agency relationship.

### 13.3 VAT and invoicing

Romanian Fiscal Code Article 271(2) treats a taxable person acting in its own name but on behalf of another in a service supply as having received and supplied that service itself. Article 271(3)(e) separately recognises transparent intermediation performed in the name and on behalf of another. These are different VAT constructions. Model A should be drafted as FiiViu supplying its own platform/intermediation service to the customer, not as FiiViu acting in its own name on behalf of the provider.

The provider remains responsible for its own 80% service supply and its own invoice/receipt obligations. FiiViu is responsible for the 20% platform service and its own invoice/receipt and VAT status. A Romanian-established small business may potentially apply the domestic SME VAT exemption below the current 395,000 RON threshold, subject to eligibility and registration rules; this is not an automatic exemption from all tax or recordkeeping obligations. The standard VAT rate and exact treatment of a platform fee should be checked against the actual supply and the entity's VAT status.

**2026 update:** Law 88/2026 amended RO e-Factura rules, effective from 1 June 2026. Older summaries saying every B2C invoice must be sent identically to RO e-Factura are incomplete. The treatment depends on the customer's fiscal identification and whether the customer is in the optional RO e-Factura register, as well as the invoice issuer's status and transaction type. B2B and provider-side invoices need their own assessment. The implementation must follow the amended OUG 120/2021, not a pre-2026 generic checklist.

### 13.4 DAC7 – likely in scope; implement rather than defer

FiiViu is not merely a static listing directory: it has provider agreements, searchable offers, booking availability, customer booking and confirmation, and it facilitates a paid experience. The experiences include time/task-based services carried out offline after being facilitated through the platform, which can be “Personal Services” under DAC7.

ANAF's DAC7 guide distinguishes a directory that only lists providers and lets the customer contact them directly (outside scope) from a platform that facilitates the transaction. FiiViu appears materially closer to the latter. The fact that only 20% is collected online and the other 80% is paid directly at the venue does not by itself establish an exclusion: the platform knows or can reasonably know the full listed booking consideration and facilitates the booking. **Working conclusion: design FiiViu as a reportable platform operator for DAC7 unless the actual flow is changed to mere advertising/referral.** Collect and verify provider tax-residence and identification details, reportable-seller status, financial account identifiers where required, total consideration, fees/commissions and activity counts; build an annual reporting process and assess registration with ANAF. Do not promise providers that direct offline collection avoids DAC7.

### 13.5 Company registration and operating boundary

Law 265/2022 Article 41 requires the relevant professionals to request Trade Register registration before starting economic activity; Law 31/1990 Article 41 makes a company a legal person from registration. Since the operator is not yet incorporated, no legal entity details can be completed and no company should be represented as already existing. Preview, software development, synthetic test data and sandbox payments are distinct from accepting real bookings or carrying on the marketplace business.

### 13.6 Consumer cancellation

OUG 34/2014 Article 16(1)(l) excludes the withdrawal right for specified leisure-activity services when a specific date or period is agreed. This is a category-specific exception for the provider's leisure service, not a blanket rule for all listings and not automatically an exception for FiiViu's own separate platform service. The current 24-hour cancellation policy can operate as a contractual cancellation benefit/rule only to the extent it does not remove mandatory rights. The platform fee refund must be analysed separately from the provider's 80% service price. For safety, provider cancellation, material changes and non-performance must trigger a clear remedy; the customer must see the precise split and consequences before payment.

### 13.7 Mandatory document corrections discovered

The repository source confirms:
- `legal/termeni-si-conditii.html`: substantive DE/EN/RO customer terms are populated. EN/RO content is machine-authored and requires legal translation review, not merely presence checks.
- `legal/termeni-furnizori.html`: substantive DE/EN/RO provider terms are populated; verify all language arrays and section parity before publication.
- The provider wording previously called the customer-paid 20% an intermediation commission. The current branch now clarifies it as a fee paid by the customer for FiiViu's own platform/intermediation service, with no separate provider commission; the customer AGB are being aligned to the same Model A wording.
- Translation completeness is no longer recorded as an empty-array blocker; legal consistency, company registration, consumer cancellation, tax and privacy verification remain launch blockers.

### 13.8 Primary-source and official references added to the assessment

- Law 209/2019 Article 4(1)(b), current consolidated wording: https://lawchat.ro/legislatie/text-complet-legea-209-2019-serviciile-plata-modificarea-acte-normative-59370?art=art_6
- Romanian Fiscal Code Article 271 (VAT treatment of intermediary services): https://vatreview.com/romania/laws/romania-fiscal-code-title-vii-vat/provision-ro-cf-t7-art-271/
- ANAF DAC7 guide, including examples distinguishing mere listing from transaction facilitation: https://static.anaf.ro/static/10/Anaf/AsistentaContribuabili_r/AEOI/GhidDAC7.pdf
- European Commission DAC7 overview: https://taxation-customs.ec.europa.eu/taxation-customs/tax-transparency-cooperation/administrative-co-operation-and-mutual-assistance/dac7_en
- Law 88/2026, official ANAF-hosted text, amending RO e-Factura from 1 June 2026: https://static.anaf.ro/static/10/Anaf/legislatie/L_88_2026.pdf
- Law 265/2022, Article 41, ONRC registration before economic activity: https://www.onrc.ro/documente/Legea%20nr.%20265_2022.pdf



## 14. Actual processor, contract and cookie-behaviour audit (30 December 2026)

### 14.1 Verification performed

This follow-up compared the current branch source with the deployed Cloudflare Worker configuration. The Cloudflare API was used only to inspect the Worker architecture, binding names and secret names; no secret values were read. The deployed Worker has Cloudflare D1, R2 and Email Sending bindings. Its secret-name list includes `RESEND_API_KEY` and `STRIPE_SECRET_KEY`, but does not include `EMAILJS_PRIVATE_KEY`. The application source uses Resend for booking/cancellation emails and Cloudflare Email Sending for certain partner/account messages. This verifies configuration and code paths, not successful delivery or the identity of the contracting party.

### 14.2 Processor and contract register

| Provider / service | Actual use found in code or deployment | Public contract/DPA review | Account-specific status |
|---|---|---|---|
| Cloudflare Workers, D1, R2 and Email Sending | Live Worker serves `fiiviu.ro/*`; D1 stores booking/account data; R2 stores provider images; the Email Sending binding is used for certain partner/account emails. | Cloudflare DPA v6.4 is effective 3 April 2026. It applies when Cloudflare processes personal data as processor/subprocessor, includes EU SCC transfer terms, and provides a 30-day advance notice process for new/replacement subprocessors. | The API confirms deployed bindings, not the signed/accepted Main Agreement or DPA Effective Date. The DPA says it becomes effective when signed or otherwise agreed. Obtain the actual account document/acceptance record and verify the named Customer. Cloudflare's Email Service-specific terms (last updated 14 December 2026) limit Email Sending to transactional emails in response to a specific customer interaction; they also allow automated scanning of email headers/body/attachments for malware, phishing and spam, and state that the service is for routing/transmission rather than durable storage or guaranteed inbox placement. The current code uses the binding for transactional partner/account emails, not newsletters or marketing. |
| Resend | `RESEND_API_KEY` is present in the deployed Worker. Resend is the primary booking, cancellation and notification email route. Payloads can include recipient email, name, booking ID, experience, date/time, booking details and cancellation link/token. | Resend DPA was reviewed. Resend states its DPA is pre-signed and in force for every account once the customer signs up; the signed copy is available under account Documents. Resend states primary processing and storage of customer data, including message content and delivery logs, are in the United States; it identifies EU SCCs and the EU-U.S. Data Privacy Framework. The DPA authorizes listed subprocessors and requires 14 days' notice of additions/replacements. | The API confirms a key exists, but does not expose the signed DPA, account legal name, plan or retention settings. Resend states 30-day email/log retention on Free, Pro and Scale plans while the account is active; confirm the actual plan and settings in the dashboard. Download and archive the signed DPA. |
| Stripe | Stripe is integrated for the online booking payment. The previously verified Stripe account was Sandbox/test mode; no live payment was performed. | Stripe DPA last updated 28 September 2026 is incorporated by reference into the Stripe customer agreement. It distinguishes Stripe's processor and independent-controller roles and allows global transfers, including to the US, subject to its transfer mechanisms and subprocessor terms. | The public DPA is not proof of the specific Stripe account's contracting entity, current agreement or account-holder identity. Verify the account agreement and the named contracting party before live mode. |
| Cloudflare Email Sending | The deployed `EMAIL` binding is used by partner/account email paths in the Worker. | Covered by Cloudflare's applicable service agreement/DPA to the extent it processes personal data as processor. | The binding is verified. The account's executed DPA and service-specific terms were not accessible through the API. |
| EmailJS | A dormant fallback remains in source, but no `EMAILJS_PRIVATE_KEY` secret is bound to the deployed Worker; the active code therefore cannot use that fallback. | EmailJS's public DPA says it becomes part of the service contract only when incorporated into the Principal Agreement or an executed amendment. | Not verified as an active processor. Do not configure the private key or activate this fallback until its DPA is incorporated and the account's contracting party is verified. |
| Google Translate / MyMemory / Argos / LibreTranslate | The previous Worker implementation sent provider offer titles, descriptions, meeting-point names and instructions to public translation endpoints. | The code used the public Google Translate web endpoint, MyMemory and public LibreTranslate/Argos mirrors, not a verified contracted Cloud Translation API. No Article 28 DPA was verified for those public endpoints. MyMemory's public terms state submitted translation segments may be stored long-term and used/shared for translation-memory and service-improvement purposes. | **Corrected in this branch:** all remote translation endpoint calls have been removed. Only local, hard-coded translations remain. Unrecognised offer text must be translated manually until a properly contracted service is selected. |
| Browser-delivered assets | Tailwind Play CDN is loaded on several pages; the homepage additionally loads Font Awesome from cdnjs and Flatpickr from jsDelivr/npmcdn; some images load from Unsplash and Flickr. | These are public CDN/content requests, not covered by the Cloudflare/Resend/Stripe DPAs merely because those providers also appear elsewhere in the stack. Their own privacy terms and any onward CDN providers apply. | Requests are visible in source and occur before a user makes a consent choice. No account-level DPA or runtime cookie behaviour was established for these asset providers. Prefer self-hosting/version-pinning to reduce third-party exposure. |

Public contract references reviewed:
- Cloudflare DPA v6.4: https://www.cloudflare.com/cloudflare-customer-dpa/
- Cloudflare Email Service-specific terms: https://www.cloudflare.com/service-specific-terms-developer-platform/
- Stripe DPA (updated 28 September 2026): https://stripe.com/legal/dpa
- Resend DPA: https://resend.com/legal/dpa/
- Resend GDPR / signed DPA and US storage FAQ: https://resend.com/security/gdpr
- EmailJS DPA: https://www.emailjs.com/legal/data-protection-agreement/
- MyMemory terms: https://mymemory.translated.net/terms-and-conditions

### 14.3 Consent and browser-storage findings

- The consent manager stores `fiiviu_consent_v1` in localStorage for up to 180 days. Necessary is always true; statistics and marketing default to false.
- No FiiViu analytics or marketing tracker is currently integrated. The statistics/marketing controls store choices but do not currently activate a tracker.
- The consent manager exposes a `loadScript` helper, but the reviewed pages do not use it to gate the static external assets.
- Tailwind, cdnjs, jsDelivr/npmcdn and remote image requests are initiated by the page independently of the consent choice. These requests may disclose IP address, User-Agent, referrer and requested-resource information to the relevant provider/CDN. Such network disclosure is not automatically a cookie, but it is personal-data processing that must be transparently described and have a lawful basis.
- Stripe.js is dynamically loaded only after the user starts the booking/payment flow; this is materially better than loading it on every page view.
- The source review did not establish whether every external asset provider sets cookies or other browser storage at runtime. A browser/network test with a clean profile is still required for first visit, reject-all, accept-all, settings changes and payment initiation. Do not describe the current consent manager as blocking all third-party requests.

### 14.4 Corrective changes made in this branch

1. Disabled the public translation API calls (Google Translate web endpoint, MyMemory, Argos and LibreTranslate). Provider-entered offer text is no longer sent to those uncontracted public endpoints. Only known local phrase translations remain; new/unknown copy requires manual translation until a contracted provider is approved.
2. Updated the DE/EN/RO privacy notice to identify the actual Cloudflare services (Workers, D1, R2 and Email Sending), Resend as the primary transactional email provider, Stripe's dual processing/controller roles, the current inactive EmailJS fallback, actual external browser resources and the relevant international-transfer disclosures.
3. Updated the DE/EN/RO cookie policy to remove the inaccurate Pexels reference, identify Unsplash/Flickr and the actual CDN assets, and disclose that these technical requests currently occur before and independently of the consent-banner choice.
4. Updated the consent banner text in all three languages to disclose that external technical resources may load regardless of the user's optional tracking choice.
5. Added regression tests for the processor disclosures, actual external resources and removal of public translation API endpoints.

### 14.5 Remaining launch requirements

**P0 – executed agreements and contracting party:** Download and retain the actual signed Resend DPA from its account Documents page; verify the Cloudflare DPA Effective Date and Main Agreement; verify the Stripe customer agreement and DPA. For each, confirm the contracting party is the registered FiiViu operator once it exists, not an unrelated individual or another entity. The connected APIs do not expose those executed documents or prove the signatory's authority.

**P0 – external browser assets:** Prefer self-hosting Tailwind, Font Awesome, Flatpickr and the images used by the site. If any remain external, document each recipient, controller/processor role, lawful basis, international transfer route and retention information. The current cookie banner is not a technical blocker for these assets.

**P0 – runtime verification:** Perform a real browser network/storage audit with a clean profile in the EEA before launch. Capture requests, cookies, localStorage/sessionStorage and other browser storage before and after reject-all, accept-all, settings changes and payment initiation. The present result is a source/configuration review, not a completed runtime scan.

**P1 – email minimisation and retention:** Confirm Resend's actual plan/retention settings and review notification templates for unnecessary personal data. Avoid sending reusable credentials in email; prefer one-time setup links. Document retention/deletion for message content, logs, cancellation tokens and provider images.

**Conclusion:** The public DPAs provide a plausible contractual framework for Cloudflare, Resend and Stripe, but the executed account documents and named customer have not been verified. EmailJS is not active. Uncontracted translation endpoints have been removed from this branch. The current consent banner does not block the site's external technical assets; the updated notices disclose this, but self-hosting and a browser-level audit remain necessary before launch.


### 14.6 Critical distinction: deployed production Worker versus this PR branch

A read-only download of the currently deployed Cloudflare Worker script was also checked after the source review. It confirms that **production has not yet received the corrections in this PR**:

- The deployed production Worker still contains the public Google Translate, MyMemory, Argos and LibreTranslate translation endpoints. The corresponding code path is used by offer creation/update and the admin translation/repair flow. It can transmit provider-entered offer titles, descriptions, meeting-point names and instructions. The MyMemory terms describe long-term storage of submitted segments. This is a live code-level exposure until the PR branch is merged and deployed; the present PR change removes those external calls but is not yet live.
- The deployed Worker still contains dormant EmailJS fallback code. The live secret/binding inventory has no `EMAILJS_PRIVATE_KEY`, so this fallback is not currently configured to send. Do not add that secret before incorporating EmailJS's DPA.
- The live secret/binding inventory confirms `RESEND_API_KEY`, `STRIPE_SECRET_KEY` and the Cloudflare `EMAIL` binding. The production code includes both Resend and Cloudflare Email Sending routes. No secret values were accessed.
- The PR branch's updated privacy/cookie notices and consent-banner clarification are not yet production website text. They remain pending merge/deployment.

No production Worker, D1 database, secrets or website assets were changed during this audit. **Until the PR is approved and deployed under the existing safety gates, the production translation API calls remain present.** Given that the platform has no real providers yet, avoid entering real personal data in provider offer fields in the production admin until this correction is deployed.


## 15. Final drafting alignment performed (30 December 2026)

The legal working texts were aligned further with the actual marketplace and 20/80 implementation:

- The customer AGB and provider agreement consistently describe FiiViu as an intermediary/platform operator and the experience provider as the party performing the experience under a direct customer-provider service contract.
- The 20% online amount is described consistently as the customer's payment to FiiViu for FiiViu's own platform/intermediation service; it is included in the displayed total. The 80% experience price is paid directly by the customer to the provider and is not collected, held or transferred by FiiViu.
- Both active affiliate agreement files now describe the actual 5% commission base as 5% of the full displayed booking value after refunds recorded by FiiViu, earned only where the 20% online platform fee was successfully paid and the booking confirmed. They also require the provider to notify FiiViu of any refund of the on-site 80% so the commission can be reviewed and manually adjusted. This removes the prior ambiguity between “net booking value” and the gross total used by the code.
- The provider agreement now requires the provider to supply and update the identification, tax-residence, tax-number, registration and financial-account information required for statutory tax/platform reporting, including DAC7 where applicable.
- The privacy notice now explains conditional DAC7 processing and reporting in DE/EN/RO, including the likely provider-data categories and Article 6(1)(c) GDPR basis where a statutory reporting duty exists.
- The amended legal files have their revision dates updated to 30 December 2026.

### DAC7 scope – careful application to FiiViu

ANAF's DAC7 guide defines a platform broadly as software connecting sellers and users for relevant activities, including arrangements for collecting and paying consideration. It excludes software that only lists/promotes an activity, only processes payments, or only redirects users. It distinguishes a directory where the customer contacts the seller and contracts/pays outside the platform from a platform that facilitates the transaction. A “Personal Service” can include time- or task-based work performed online or offline after being facilitated through a platform. See the official ANAF guide: https://static.anaf.ro/static/10/Anaf/AsistentaContribuabili_r/AEOI/GhidDAC7.pdf.

FiiViu is designed to do more than list contact details: it provides availability, booking, confirmation and payment of its own 20% platform service fee. This creates a substantial basis to assess FiiViu as a platform operator for relevant services. However, the exact reportable consideration paid to the provider must be mapped carefully because the 80% is paid directly offline and is not received by FiiViu. The platform should retain the full booking value and provider transaction facts it actually knows or can reasonably know, and implement DAC7 due diligence/reporting if the statutory criteria are met. Do not represent DAC7 as definitively triggered for every listing without classifying the actual activity and consideration.

### Remaining items that cannot be completed by drafting alone

1. The legal operator is not incorporated. The legal name, legal form, CUI, ONRC number, registered office, representative and VAT status cannot lawfully be invented. All placeholders must remain until the official company record exists. Do not open commercial onboarding, accept real bookings or switch Stripe to live mode under a fictional or unidentified operator.
2. The public Cloudflare, Resend and Stripe DPAs have been reviewed, but public terms do not prove which legal person is the account customer or the account-specific acceptance/effective date. This is an account-identity verification point, not a request for the user to research public documents.
3. The cookie notice currently discloses external technical resources that load before consent. That disclosure does not itself make all such requests lawful under ePrivacy/GDPR. The durable correction is to self-host Tailwind, Font Awesome and Flatpickr, avoid third-party image embeds where possible, and then perform a clean-browser storage/network audit. The current source review is not a completed runtime audit.
4. The current cancellation/refund policy is a commercial rule, not a substitute for statutory rights. The fixed-date leisure-service withdrawal exception must be applied only where its statutory conditions are met; the FiiViu platform service must be assessed separately. A mandatory refund cannot be denied by the 24-hour rule.
5. The 20/80 treatment, VAT/invoicing and the distinction between FiiViu's own fee and the provider's experience price remain fact-sensitive under Romanian tax and payment-services law. The draft is internally consistent with the code, but this memo is not a binding legal opinion or a tax ruling.

**Practical status:** the legal texts are now materially aligned as a Romanian marketplace/intermediary working set. They are not a lawful final publication package until the operator is incorporated and its mandatory identity data are inserted. No real provider accounts exist, so no provider data have been collected. No production deployment, merge, live charge or production database change was performed.


### 15.1 Multilingual terms completed and regression coverage added

The customer booking terms now have substantive DE/EN/RO sections rather than empty English/Romanian arrays. The provider terms now include matching German, English and Romanian sections for provider account/listing operations, confirmed bookings, service performance, cancellations/no-shows and DAC7 cooperation. The German provider version was missing sections 14–16 and those have now been added. The legal regression test was expanded to assert multilingual section presence and that the registered-office field remains an explicit placeholder rather than a guessed Bucharest address. Revision dates on the affected legal pages were aligned to 30 December 2026.

The cancellation/refund page now has complete DE/EN/RO versions, each distinguishing FiiViu's 20% online platform fee from the provider's 80% on-site experience price and assigning refunds of any on-site payment to the provider where due. Its registered-office address is a placeholder; no assumed Bucharest address is published.

The latest commit includes legal text and test changes. GitHub syntax, validation, responsive and Cloudflare Pages checks were running at the time of this memo update; results must be checked before merging. No production merge/deployment was performed.


### 15.2 Provider contract version and onboarding gate

The actual provider self-registration flow and the PDF emailed after acceptance were checked, not just the visible legal page. The old implementation generated and logged a v1.2 Romanian contract snapshot that still described the 20% as a commission/advance, even after the website text had been changed. This inconsistency has been corrected for new acceptances:

- New provider acceptances are versioned **v1.3**, effective 30 December 2026.
- A new `buildProviderContractSnapshotV13` is used for new sign-ups and for later retrieval of v1.3 contract PDFs. The historical v1.2 snapshot remains intact for older acceptances.
- The v1.3 PDF snapshot now describes the 20% as the customer's fee for FiiViu's own platform/intermediation service; the 80% is paid directly to the provider. It includes cancellation/refund, provider cooperation and conditional DAC7 clauses.
- The provider registration checkbox now describes the same 20/80 allocation and v1.3 version as the page and PDF.
- Provider self-registration now fails closed until four official operator identity values are configured: legal name, registered address, CUI and Trade Register number. This prevents a new provider from accepting a contract whose platform counterparty is not yet legally identified.

This is a deliberate launch safeguard because the operator is not yet incorporated. It does not create or infer the missing company details. Existing historical contract records remain associated with their original v1.2 version and are not rewritten.


### 15.2 Digital Services Act notice-and-action channel

The DE/EN/RO customer terms now include a free notice channel for potentially illegal content at info@fiiviu.ro. The notice requirements ask for the exact URL/location, reasons, notifier name and contact email, and a statement of accuracy to the notifier's best knowledge. The terms state that sufficiently precise notices are reviewed diligently, objectively and in a timely manner, with acknowledgement and decision/reasons where required by law. A regression test covers all three language variants. This is a drafted operational process; FiiViu must monitor the mailbox and actually follow the process once the platform accepts user/provider content.


### 15.3 Provider-facing payment terminology corrected

A final cross-check of actual provider-facing screens and media found stale wording that still called the 20% customer payment an “advance/deposit” and described it as a provider commission. The provider registration page now states that the customer pays FiiViu 20% for FiiViu's own platform/intermediation service, that this is not an advance collected on the provider's behalf, and that the provider owes no separate commission. The provider dashboard table, booking details, cancellation confirmation and payment summary now call it the FiiViu platform fee. The German payment-proof page now uses “Plattformgebühr” rather than “Anzahlung”. The outdated provider flyer image, which repeated “20% avans online = comision FiiViu”, was removed from the live registration page and replaced with accurate text. Regression coverage was added to prevent this terminology from returning.


### 15.4 Verification of the current pull-request head

At commit `8fe91cab087402fcc7acf503e286d794c79abca8`, the following GitHub checks completed successfully: JavaScript syntax, validation tests, responsive homepage checks, Cloudflare Pages build, Workers build and the isolated `getlocalis-preview` deployment. This verifies the tested branch and preview only. It is not a production deployment, legal approval or authorization to accept live payments. The pull request remains separate from `main`; the production Worker and production D1 were not changed.


### 15.5 Checkout consent evidence

The checkout now separates the general booking-terms acceptance from a required, unchecked-by-default express request for FiiViu to begin its own platform/intermediation service immediately. The customer-facing text explains that loss of the statutory withdrawal right for that FiiViu service can occur only after full performance and only where the statutory conditions are met. The browser sends the version identifier and affirmative selections; the marketplace Worker adds a server-generated ISO timestamp, and the Stripe PaymentIntent metadata records the terms version, immediate-start request, withdrawal acknowledgement and timestamp. The payment endpoint rejects requests without these fields. This is an evidence trail for the online acceptance, not proof that the service was in fact fully performed; the withdrawal exception must still be applied only when its legal requirements are satisfied.


### 15.5 Checkout evidence for the separate FiiViu platform service

The customer checkout now has a separate required checkbox (in addition to acceptance of the booking terms) requesting immediate commencement of FiiViu's own platform/intermediation service and acknowledging possible loss of the withdrawal right for that separate service only after full performance and only where statutory conditions are met. The request, acknowledgement, terms version and ISO timestamp are sent to the Worker and written to Stripe PaymentIntent metadata. The Worker rejects PaymentIntent creation if the required declarations or timestamp are absent. This record does not waive rights relating to the provider's experience service and must not be used to claim that a fixed-date leisure-service exception applies to every listing.

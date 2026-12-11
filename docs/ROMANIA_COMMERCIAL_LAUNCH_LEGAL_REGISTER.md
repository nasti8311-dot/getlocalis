# FiiViu — Romania commercial-launch legal remediation register

**Scope:** public commercial operation of fiiviu.ro by an operator established in Bucharest, Romania, for Romanian/EU consumers and experience providers.

**Status:** working legal/technical issue register, not a legal opinion, tax opinion, authorisation, or certification of compliance. It records source-code/document findings and the work that must be completed before commercial activation. No company facts, licence numbers, tax conclusions, retention periods, or provider identities may be invented.

**Business model currently represented in the code and terms:** FiiViu intermediates individual experiences. Customer pays 20% online to FiiViu; the remaining 80% is paid directly by the customer to the experience provider at the venue. The provider performs the experience. FiiViu does not collect or transfer the 80%. Stripe has been used only in test mode; Live has never been enabled. This description must be checked against the real contracts, invoices, accounting entries, checkout, refunds and actual conduct.

## 1. Release decision

Do not enable public commercial bookings until the mandatory launch gates in section 9 are evidenced. The website may remain in development/test mode with synthetic providers, but test providers must not be presented as real verified businesses and must not generate real payments or commissions.

The following are explicitly deferred until the operator is incorporated and the real operating model is confirmed:
- legal entity name, CUI, ONRC number, registered office, CAEN codes, VAT status and any applicable authorisations;
- accountant/counsel decision on the 20% fee, VAT, invoicing, RO e-Factura and DAC7;
- Stripe Live configuration and end-to-end live readiness;
- real-provider onboarding, trader verification and publication.

A Bucharest registered office does not create a separate general “website licence”. However, the operator's registered activities and any regulated experience categories must be checked; sector-specific permissions remain applicable.

## 2. Confirmed findings in current repository

| Priority | Finding | Current evidence | Required treatment |
|---|---|---|---|
| P0 | The operator legal identity is not yet available because incorporation is deferred. The draft no longer asserts that “FiiViu S.R.L.” already exists; the actual legal entity, CUI, ONRC number, registered office, CAEN codes, VAT status and authorisations remain unfilled. | `legal/impressum.html`, `legal/politica-de-confidentialitate.html`, customer/provider/affiliate terms. | Keep commercial launch blocked. After incorporation, publish exact official company particulars and confirm the contracting party. Do not accept commercial contracts in the name of a not-yet-formed company. |
| P0 | ANPC Order 225/2023 requires specified operator information to be visible at first contact and before an order. | Draft now shows the full set of operator identity placeholders in the site-wide footer, offer detail and checkout, with the full legal notice page linked from the footer. | After incorporation, replace every placeholder with official data and verify the exact first-contact placement and completeness with Romanian counsel. |
| P0 | Checkout previously combined contractual acceptance and privacy acknowledgement in one required checkbox. This has been separated: the required checkbox now covers booking terms/cancellation only, and the privacy policy is a separate notice/link. The Art. 11^1 online withdrawal interface, declaration ledger, multilingual durable-medium receipt and provider-notification attempt have been added in this draft; conditional early-performance requests/acknowledgements remain unimplemented. | `index.html`; `withdraw-contract.html`; `worker-entry.js` `/api/consumer-withdrawal`; `secure-entry.js` public route; `migrations/029_consumer_withdrawal_declarations.sql`; customer terms section 19. Draft only; not merged/deployed or end-to-end tested. | Keep commercial checkout blocked pending end-to-end and legal validation. The draft function records the booking reference, matching customer email, selected contract scope, declaration and UTC timestamp; retries reuse the same request ID, a durable-medium acknowledgement is sent, and provider notice is attempted using the booking's provider reference. Test actual delivery, retry/recovery, provider forwarding, statutory-period visibility and contract scope with counsel. Implement conditional Art. 8(8) early-performance requests/acknowledgements where legally required; do not apply a blanket waiver or assume every dated experience is exempt. |
| P0 | Romanian marketplace information required by OUG 34/2014 Art. 6^1 is now implemented in the draft for verified business providers. | Public API returns only active providers with `verification_status='verified'` and `trader_self_certified=1`; offer detail and checkout show professional-trader status, company name, registered address, phone, email, CUI, Trade Register number and VAT ID where supplied. Customer terms explain provider responsibility and the 20/80 split; category pages disclose the actual ordering. | End-to-end browser-test every offer/checkout path and confirm that all legally required provider fields are present before publication. No non-trader offers are currently supported; do not allow them without a separate legal and product flow. |
| P0 | The ranking disclosure has been corrected to match the reviewed implementation: fixed-order featured category cards and public offer lists ordered by internal offer ID descending; no weighted relevance/price/quality/demand score or paid ranking is currently used. | `legal/termeni-si-conditii.html`, `legal/anbieter-bedingungen.html`, `index.html`, `marketplace-entry.js`. | Re-verify the complete search/listing path before launch. If ranking logic changes or paid placements are introduced, update the disclosures and identify the actual main parameters and relative importance. Re-check the whole search/listing path before sign-off. |
| P0 | Provider terms need full P2B alignment for changes, restrictions, termination, ranking and data access. | `legal/anbieter-bedingungen.html` sections 5–6 and data clauses. | Review against Regulation (EU) 2019/1150; add durable-medium change notices, statement of reasons, applicable notice periods, ranking, access to data and complaint process/exemption assessment. |
| P1 | Customer terms describe the 20/80 flow but do not settle whether the 20% is FiiViu's own consumer-facing intermediation service fee or a provider-paid commission collected from the customer. | Customer/provider terms and current payment implementation. | Counsel/accountant must classify the legal supplier of the intermediary service, recipient of the fee, invoice issuer, VAT treatment and the consumer contract. Make every page, receipt and Stripe descriptor consistent. |
| P1 | Affiliate terms calculate 5% on the full booking value although FiiViu receives 20% online; “net booking value” and tax/invoice basis are not sufficiently defined. | `legal/affiliate-bedingungen.html` sections 3–7. | Define gross/net, VAT, discounts, partial/full refunds, no-show, chargebacks, earned/available/payable dates, settlement statement, invoice/tax documents and marketing disclosure. |
| P1 | Privacy policy now describes Resend as the primary operational sender and EmailJS only as a configured fallback, and separately discloses provider verification and online withdrawal data. | `legal/politica-de-confidentialitate.html`, `worker-entry.js`. | Confirm actual enabled services, controller/processor roles, DPAs, locations, subprocessors, international transfer safeguards and retention before publication. The full browser/network inventory remains unverified. |
| P1 | Cookie policy describes homepage resources, but no complete full-route browser/network inventory has been evidenced. | `assets/js/fiiviu-consent.js`: `fiiviu_consent_v1` in localStorage, 180-day consent age, necessary always on, statistics/marketing default off, accept/reject/settings and persistent settings control. `loadScript()` gates optional scripts, but no actual optional integration was found in that manager. | Verify all routes and network/storage behaviour in a real browser. Distinguish storage/access from ordinary third-party resource requests and separately document GDPR disclosures for IP/referrer transfers. Keep optional integrations disabled until consent gating is proven. |
| P1 | DAC7 has not been resolved for experience providers. | Current legal brief does not contain a complete operational assessment. | Determine whether the platform facilitates reportable “personal services” and whether FiiViu is a reporting platform operator under Romanian Fiscal Procedure Code Art. 291^5 and ANAF rules. If applicable, build due diligence, seller data, annual reporting and recordkeeping before first reportable activity. |
| P1 | RO e-Factura, VAT and invoice responsibility are not yet mapped to each payment leg and affiliate commissions. | Current legal brief identifies questions, not a tax workflow. | Accountant must map invoices/receipts for FiiViu's 20%, provider's 80%, B2B affiliate commission and refunds; determine VAT status, invoice timing, e-Factura scope/deadlines and accounting records under current rules. |
| P1 | DSA applicability/exemptions and the notice-and-action process need a documented assessment. | Existing legal brief focuses on Art. 29 and draft trader verification. | Assess hosting/online-platform status, Arts. 11–17, 19, 24(3), 29–32, and Law 50/2024. Implement applicable contact points, notice form, reasoned decisions and recordkeeping. |
| P0 | Romanian-first defaults have been set for the homepage and core customer legal pages; the provider/affiliate legal pages also default to Romanian. | `index.html`, `legal/termeni-si-conditii.html`, `legal/impressum.html`, `legal/politica-de-confidentialitate.html`, `legal/politica-cookie.html`, `legal/anbieter-bedingungen.html`, `legal/affiliate-bedingungen.html`. | Verify every first-visit path, consent banner, dynamic checkout and language switch in browser preview. Preserve explicit DE/EN selection. |
| P2 | Sector-specific legality is stated generally but not operationalised by offer category. | Provider terms section 3. | Build a category-to-permit/qualification/insurance checklist for the actual experience types. No generic blanket permit should be claimed. |

## 2A. Changes already made in this draft (not production)

- Romanian is now the first-visit default on the homepage and reviewed customer/provider/affiliate legal pages.
- The unregistered “FiiViu S.R.L.” assertion has been removed from the draft imprint/privacy/customer terms; actual company identity remains a hard launch gate.
- Customer and provider ranking disclosures now describe the reviewed implementation rather than unsupported weighted factors.
- Checkout contractual acceptance is separated from the privacy notice. The Romanian payment CTA now explicitly says the order carries a payment obligation; equivalent binding-order wording is used in English, with the German binding-booking wording retained.
- Regression assertions cover the Romanian checkout wording, separate privacy notice and online withdrawal route/ledger/receipt. Latest CI and Worker preview must pass before this draft is considered technically validated.

These are draft changes only. They now include an Art. 11^1-style online withdrawal interface, declaration ledger, multilingual durable-medium acknowledgement and provider-notification attempt. They still do not implement conditional early-performance consent or complete Art. 6^1 offer-level trader disclosures, and they do not supply legal/accounting determinations.

## 3. Applicable Romanian and EU legal framework

The applicability below is a launch-screening map. Counsel must confirm current consolidated text, exact applicability and any sector-specific rules at the time of launch.

### A. Operator identity, e-commerce and online consumer disclosures
- **Law 365/2002 on electronic commerce, Art. 5**: easy, direct, permanent and free access to service-provider identity, establishment, contact details, public-register number, tax registration code and authorisation details where applicable. Art. 6 governs commercial communications.
- **ANPC Order 225/2023, Arts. 1–3**: online operators must display the required legal-operation particulars; Art. 3 requires them in the consumer's field of view at first contact and before ordering.
- **OUG 34/2014, Arts. 6, 6^1 and 8**: pre-contract information, online-marketplace-specific information, and order button/express acknowledgement of payment obligation.
- **Law 363/2007**: misleading actions/omissions, commercial practices and clear presentation of material information.
- **Law 193/2000**: unfair terms in consumer contracts; standard clauses must be transparent and must not create a significant imbalance contrary to good faith.
- **Civil Code (Law 287/2009)**: general contract formation, performance, liability and interpretation rules.

### B. Distance contracts, cancellation and withdrawal
- **OUG 34/2014, Arts. 6–8, 9–16 and 22**: pre-contract disclosures, contract confirmation on a durable medium, withdrawal rights, exceptions, early performance, reimbursement and consent requirements.
- **Art. 16(l)** may exempt certain leisure services where the contract specifies a particular date or period. Do not assume every experience, the platform's separate intermediation service or every 20% fee automatically falls within this exception.
- Where the exception does not apply and performance is requested during the withdrawal period, implement the applicable express request/acknowledgement; where the statutory conditions apply, full performance may end the withdrawal right. A general “I accept the terms/privacy policy” checkbox is not a substitute.
- Customer cancellation policy (24-hour threshold) must be assessed separately from statutory withdrawal rights, provider cancellation, non-performance, force majeure, no-show and refunds. Avoid blanket forfeiture where it could be an unfair term or contradict mandatory rights.

### B1. 2026 amendment — OUG 18/2026 (effective dates now passed)

- **Emergency Ordinance (OUG) 18/2026**, published in Monitorul Oficial no. 236 on 26 March 2026, amends Law 363/2007 and OUG 34/2014. Its commencement is staggered: the provisions listed in Art. IV(1) apply from 19 June 2026; the remaining consumer-protection/green-transition provisions listed in Art. IV(2) apply from 27 September 2026. Both dates have passed as of this register's review date (11 December 2026).
- The amendment inserts **OUG 34/2014 Art. 11^1**, an online withdrawal function for distance contracts concluded through an online interface. The function must be clearly labelled (the statutory example is “retrageți-vă din contract aici” or an equally unambiguous phrase), visible and easily accessible throughout the applicable withdrawal period; it must let the consumer identify themselves and the contract, submit a withdrawal declaration and expressly confirm it. The trader must promptly send a durable-medium acknowledgement containing the declaration and its date/time. The precise scope for FiiViu's separate intermediation contract and experience-provider contract, and the interaction with statutory exceptions, must be confirmed by Romanian counsel. Until then, do not assume that a dated leisure experience removes every withdrawal right or removes the need to assess the function.
- The amendment also updates OUG 34/2014 pre-contract information and the information that must be highlighted immediately before an electronic paid order (Art. 8(2)), including the revised cross-references in Art. 6. Re-check the final Romanian checkout against the amended text rather than relying on a historic checklist.
- The amendment adds consumer-information rules for distance contracts for **financial services** (Arts. 16^1–16^5). These are not automatically applicable merely because FiiViu uses Stripe to collect a booking fee; counsel must decide whether any actual FiiViu contract is a financial service. Do not misclassify ordinary experience booking as a financial service.
- Law 363/2007 changes include new definitions and prohibitions concerning misleading environmental claims, sustainability labels and future environmental-performance claims. FiiViu's marketing and provider listings must not use generic “green”, “eco”, “sustainable”, “zero impact” or similar claims unless the exact claim is substantiated and compliant. The new rules are relevant if such claims are made; they do not require FiiViu to make environmental claims.

**Repository implementation notes from the code review (11 December 2026):**
- The home page and reviewed legal pages now default to Romanian (`lang="ro"` / Romanian-first language selection); explicit DE/EN selection remains available. Verify all first-visit and persisted-language paths in a browser.
- The current homepage's featured area is not a relevance/price/demand ranking: `getFeaturedItems()` selects the first item in three fixed categories. The reviewed public-offer query in `worker.js` currently orders by category/title/ID ascending; confirm the full UI ordering path before final disclosure. No weighted relevance/price/demand score or paid ranking was identified in the reviewed paths.
- The consent manager records necessary/statistics/marketing choices in `localStorage` for up to 180 days; optional categories default off and the UI has accept, reject and settings controls. It exposes a gated optional-script loader, but the reviewed file does not itself activate a statistics or marketing vendor. This does not prove that every route or third-party request is consent-compliant.
- The checkout now separates contractual acceptance from the privacy information notice. The Romanian payment button says “Plătește 20% acum – comandă cu obligație de plată”; English uses “place binding order” and German “Zahlungspflichtig buchen”. Counsel must still confirm that the complete pre-order summary contains all required facts and whether a conditional early-performance request is required for any offer.

### C. Online marketplace and trader terms
- **OUG 34/2014 Art. 6^1**: main ranking parameters and their relative importance; whether the third-party supplier is a trader; how consumer obligations are shared between marketplace and trader; other required marketplace disclosures.
- **Regulation (EU) 2019/1150 (P2B), Arts. 3–9**: clear terms; changes notified on a durable medium and normally not before at least 15 days (subject to statutory exceptions); reasons and process for restrictions/suspensions/termination; normally 30 days' notice for termination of the whole service (subject to exceptions); ranking; differentiated treatment; data access; additional distribution channels/affiliate programmes; IP information.
- P2B internal complaint-handling/mediation obligations in Arts. 11–12 have specific micro/small-enterprise exemptions; do not mistake those for a blanket exemption from P2B.

### D. Digital Services Act
- **Regulation (EU) 2022/2065 (DSA)** and **Romanian Law 50/2024**; ANCOM is Romania's Digital Services Coordinator.
- Assess intermediary-service, hosting and online-platform status. Depending on classification, relevant obligations can include Arts. 11–17 (contact points, terms, transparency, notice-and-action, statements of reasons, criminal offences).
- **Art. 19** exempts qualifying micro/small online platforms from Section 3 (Arts. 20–28), except Art. 24(3); it does not erase the general hosting/intermediary duties.
- **Art. 29** separately exempts qualifying micro/small online platforms from Section 4 trader-traceability duties (Arts. 30–32). Confirm status under Recommendation 2003/361/EC, including linked/partner enterprises and aggregation. If the exemption does not apply, implement trader information collection, best-efforts checks, public presentation and retention/deletion obligations.
- Do not require ID documents or payment-account data from synthetic test providers. For real providers, collect only what the applicable law requires and protect it with access controls and a documented retention schedule.

### E. Privacy, cookies and electronic marketing
- **GDPR (Regulation (EU) 2016/679)**: Arts. 5–6, 12–14, 24–28, 30, 32–35, 44–49 and 77; assess controller/processor or joint-controller roles, lawful bases, transparency, data-subject rights, processor agreements, security, breach handling, DPIA and international transfers.
- **Romanian Law 190/2018** supplements GDPR.
- **Law 506/2004, Art. 4(5)**: storing information or accessing information already stored on a user's terminal equipment is permitted only with the user's agreement and clear, complete prior information about the purpose; the rule also covers third-party storage/access. Apply the statutory strictly-necessary exception only where its conditions are actually met. Verify the current consolidated text and the precise implementation.
- **Law 365/2002, Art. 6**: commercial email rules; marketing communications must be clearly identifiable and require a valid legal basis/consent under the applicable Romanian rules. Separate transactional booking emails from promotional marketing.
- Build a complete inventory of Cloudflare, Stripe, Resend/EmailJS, analytics, fonts/CDNs, maps, embedded media, localStorage/sessionStorage, cookies and any referral attribution. A cookie banner does not cure third-party requests that occur before consent.

### F. Tax, invoicing, reporting and payments
- **Law 227/2015 (Fiscal Code)** and implementing rules: VAT classification/place of supply, taxable amount, invoicing and tax treatment of FiiViu's intermediation service and provider's experience service.
- **OUG 120/2021** and amendments: RO e-Factura obligations, scope, reporting format and deadlines. As of 1 January 2026, OUG 89/2025 amended Art. 10(7): the general transmission deadline is five working days from invoice issuance, but no later than five working days from the statutory invoice-issuance deadline. An accountant must confirm scope, exceptions and deadlines for each transaction type and taxpayer status.
- **Law 207/2015, Art. 291^5**, as amended for **DAC7** by **OG 16/2023**, and ANAF implementing orders/guidance: platform operator due diligence/reporting for relevant activities. ANAF's DAC7 guidance expressly includes personal services performed online or physically offline after being facilitated by a platform. Assess each experience category and provider; do not assume all experiences are outside scope.
- **Law 82/1991**: accounting records and supporting documents; confirm current retention period for each accounting record. Do not apply accounting retention periods indiscriminately to all personal data.
- **Law 209/2019 on payment services** and PSD2 (check the consolidated text in force from 5 March 2026): obtain counsel's classification of the 20% amount and payment flow. The current direct 20/80 structure must remain factually consistent: FiiViu receives its own clearly defined fee; the provider receives the 80% directly. If FiiViu later collects/holds/transmits provider funds, reassess payment-services authorisation/exemptions before changing the flow.
- Affiliate payouts: determine whether the partner is an individual or business, the tax documents required, withholding/reporting responsibilities, VAT and e-Factura treatment, and whether the 5% commission is calculated on VAT-inclusive or VAT-exclusive value.

### G. Company formation and activity permissions in Bucharest
- Confirm ONRC incorporation, exact legal name, registered office, CUI, Trade Register number, CAEN Rev. 3 activities and any required declarations/authorisations before public commercial activity.
- Law 365/2002 does not impose a blanket prior licence merely because the service is online, but it does not override licences/permits required for regulated activities.
- Build a provider-category matrix for the actual inventory (e.g. food/alcohol, transport, sports/adventure, childcare/minors, health/beauty, tourism/package travel). Only include categories actually offered. Verify each provider's authorisations, qualifications, insurance and consumer-safety obligations.
- If FiiViu begins combining travel services into packages or linked travel arrangements, separately assess OUG 2/2018 and applicable travel rules; do not treat a simple individual experience marketplace as a package-travel operator without the factual elements.

## 4. Required content and product changes by page

### `legal/impressum.html` / operator information panel
- Use the exact legal entity name and registered office from ONRC.
- Show CUI, Trade Register registration number, contact email and effective contact channel; VAT ID if registered; relevant authority/licence details if required.
- Add CAEN/authorisation information required by Order 225/2023 in the applicable manner.
- Surface required information at first contact and before order, not solely in footer/legal page.
- Ensure all three language versions say the same thing and no pre-incorporation S.R.L. assertion remains.

### `legal/termeni-si-conditii.html` and booking UI
- Identify the actual contracting party for (i) FiiViu's intermediation/20% service and (ii) the provider's experience/80% service.
- Show full total price, 20% due online, 80% payable to provider on site, accepted on-site payment methods, who issues each invoice/receipt and how taxes are included.
- Show trader/non-trader status and provider identity for each offer; explain who is responsible for performance, safety, cancellations and complaints.
- Explain ranking parameters and their relative importance in a separate, directly accessible interface section; ensure the explanation matches the code.
- Classify each service for withdrawal. Add conditional early-performance consent/acknowledgement only where legally required; do not blanket-waive statutory rights.
- Use an unambiguous Romanian payment-obligation button, e.g. wording counsel approves that clearly communicates “order with obligation to pay”; test the Romanian label, not just German/English.
- Send durable-medium confirmation with contract content, trader identity, total price/payment split, date/time, cancellation terms and contact details.
- Reconcile 24-hour cancellation, provider cancellation, weather, non-performance, no-show, refund timing and payment processor capabilities; keep mandatory rights intact.

### `legal/anbieter-bedingungen.html`
- Identify parties and provider's trader status/identity obligations.
- Set out P2B-compliant grounds/process for listing restrictions, suspension and termination; statement of reasons and durable-medium notices.
- Provide change-notice process and notice period; preserve exceptions allowed by P2B.
- Explain ranking parameters and relative importance; explain paid placement/differentiation.
- Explain provider access to booking/customer data, permitted uses, retention, downloads and data portability where applicable.
- Include complaint handling or document the applicable micro/small-enterprise exemption.
- Make the 20% FiiViu fee and direct 80% provider collection unambiguous, including refund, cancellation, chargeback and tax/invoice allocation.
- Require permits, qualifications, insurance and safety information only as relevant to the specific category; verify rather than rely only on self-certification.

### `legal/affiliate-bedingungen.html`
- Define “net booking value”, VAT treatment, discounts, refunds, partial refunds, cancellations, no-shows and chargebacks.
- State when commission is earned, pending, payable, disputed and settled; add a statement/reconciliation and a clear payment timeline.
- Define eligible affiliate types and tax/invoice documents, including Romanian individual/business cases as applicable.
- Require clear commercial/affiliate disclosure in advertising, prohibit misleading claims and unlawful unsolicited email; document referral tracking and cookie/storage behaviour.
- Align 5% calculation with FiiViu's actual 20% revenue and accounting model.

### `legal/politica-de-confidentialitate.html` and internal GDPR pack
- Replace “and/or” vendors with actual active services and list their roles/categories.
- Add complete Art. 13/14 disclosures: controller, purposes, legal bases, legitimate interests, recipients, transfers, retention criteria, rights, complaint to ANSPDCP, mandatory/optional fields and consequences.
- Decide controller roles with providers and affiliates; execute Art. 28 DPAs with processors.
- Maintain processing records, vendor/subprocessor list, transfer assessment/SCCs where needed, access controls, incident/breach procedure and retention/deletion schedule.
- Assess whether a DPIA is required; appoint a DPO only if GDPR Art. 37 criteria are met.
- Do not retain ID copies, payment-account data, IP addresses or browser fingerprints by default without a documented necessity, legal basis, access controls and deletion period.

### `legal/politica-cookie.html` and consent manager
- Scan every route and all consent states; identify cookies, local/session storage, pixels, SDKs, third-party calls and their purpose/provider/duration.
- Prevent non-essential storage/access and trackers from firing before consent.
- Offer accept all, reject all and granular settings with comparable ease; store proof of consent/version; make withdrawal as easy as giving consent.
- Update the policy only from the verified inventory; describe external resource IP transfers even when they are not cookies.
- Separate transactional email from marketing and obtain the legally required marketing consent.

## 5. DAC7 and tax workflow — mandatory accountant decision

For each experience category, record whether the provider's work is a “personal service” facilitated by FiiViu. ANAF guidance describes personal services as time- or task-based work requested by a user and performed online or physically offline after facilitation through a platform.

Accountant/counsel must decide:
1. Is FiiViu a “platform operator” and a reporting platform operator under the Romanian Fiscal Procedure Code?
2. Which providers are reportable sellers and what due-diligence steps apply?
3. Which seller identity, tax residence, TIN, VAT and financial-account information must be collected?
4. Which consideration, fees/commissions, refunds and activity counts must be reported?
5. What annual due dates, notifications, correction processes and record-retention duties apply?
6. Whether a platform operator exemption/election or reporting in another EU jurisdiction is available and properly documented.

Do not collect real provider tax or bank details from test/fantasy providers.

## 6. 20/80 model — mandatory written classification

The present code and terms describe 20% as FiiViu's full intermediation fee and 80% as paid directly to the provider. Before commercial launch, obtain written Romanian legal/accounting confirmation of:
- whether the customer separately contracts for a FiiViu intermediation service and a provider experience, or whether another agency/commission structure applies;
- whether FiiViu's 20% fee is consumer-paid consideration for FiiViu's own service or a provider commission collected on the provider's behalf;
- who is supplier/merchant of record for each amount and who issues each invoice/receipt;
- VAT status, tax point, VAT rate/place of supply, taxable amount, discounts and refunds for each leg;
- whether Stripe is processing FiiViu's own fee only and whether any payment-services exemption is relied upon;
- how chargebacks, provider cancellation, customer cancellation and non-performance are allocated;
- how affiliate commissions are booked and taxed.

No change to payment routing, Stripe Live, Connect or provider payouts is authorised by this register.

## 7. Romanian-language and interface requirements

Romanian is the primary language for the Romanian market. Before launch:
- Make Romanian the default for Romanian visitors and preserve a user-selected language consistently.
- Ensure the Romanian versions of customer terms, provider terms, privacy, cookie and operator information are complete, legally equivalent and not machine-translated placeholders.
- Show required disclosures before checkout and in the durable-medium confirmation.
- Use a Romanian button label that unmistakably states a payment obligation.
- Ensure prices, VAT, fees, payment split and refund rules are consistent across search results, offer pages, checkout, email, receipt and terms.
- Keep legal links functional on mobile and desktop and accessible without requiring login.

## 8. Operational evidence to retain

Maintain a controlled launch folder/register containing:
- ONRC company documents, CUI and CAEN/authorisation evidence;
- signed legal/accounting opinions on 20/80, VAT, invoices, DAC7 and e-Factura;
- approved versions of all Romanian terms and translation sign-off;
- P2B/DSA applicability and micro/small enterprise calculations (including linked enterprises);
- provider verification decisions and evidence only for real providers;
- GDPR processing records, DPAs, transfer assessments, retention schedule and cookie scan;
- consent/contract acceptance version, timestamp and event records;
- complaint, notice-and-action, refund, incident and support procedures;
- isolated Stripe test results, webhook evidence, refund and cancellation tests; no live payment before explicit approval.

## 9. Launch gates and exit evidence

| Gate | Owner | Exit evidence | Can be completed before incorporation? |
|---|---|---|---|
| Draft legal text architecture and Romanian translations | FiiViu + Romanian counsel | Counsel-reviewed RO master texts and aligned DE/EN translations | Yes, as drafts only |
| Operator identity and Order 225/2023 display | Founder + ONRC | Official ONRC/CUI/address/CAEN data and visible disclosure test | No |
| Consumer checkout and withdrawal logic | Developer + counsel | Offer classification, conditional consent, payment button, durable confirmation tests | Draft/code prep yes; final approval after business model review |
| P2B provider terms | Counsel + developer | Article-by-article review, notice/reasoning/ranking/data access workflow | Draft yes |
| DSA applicability and workflows | Counsel + compliance owner | Written status/exemption assessment and applicable notice/decision process | Assessment can start now; real provider gate after |
| Real provider onboarding | Operations + counsel | Real trader identity and category-specific permits/verification | No; synthetic providers are excluded |
| Privacy/cookies | Privacy lead + developer | Full-route scan, active vendor list, DPAs/transfers, consent test, retention schedule | Technical inventory yes; final vendor/legal data after setup |
| DAC7, VAT, e-Factura and accounting | Romanian accountant | Written memo and working reporting/invoicing process | Preliminary design yes; final after entity and tax registration |
| Affiliate programme | Accountant + counsel | Commission basis, tax docs, ad disclosures and payout procedure | Draft yes |
| Stripe end-to-end | Developer + founder | Isolated test of 20%, redirect, booking, email, refund, no 80% transfer | After entity/test account setup as chosen by owner |
| Commercial activation | Founder | All applicable gates signed off; explicit decision to enable real offers and payments | No |

## 10. Authoritative sources to verify at final legal sign-off

- Law 365/2002 (electronic commerce), consolidated text: https://legislatie.just.ro/Public/DetaliiDocumentAfis/288595
- OUG 34/2014 (consumer rights): https://legislatie.just.ro/Public/DetaliiDocument/159067
- OUG 18/2026 amending OUG 34/2014 and Law 363/2007 (including staggered effective dates and Art. 11^1 online withdrawal function): https://legislatie.just.ro/Public/DetaliiDocument/308474
- ANPC Order 225/2023: https://infodosar.ro/monitorul-oficial/autoritatea-nationala-pentru-protectia-consumatorilor/32965-ordin-225-2023
- Law 193/2000 (unfair consumer terms): https://legislatie.just.ro/Public/DetaliiDocumentAfis/254145
- Law 363/2007 (unfair commercial practices): https://legislatie.just.ro/Public/DetaliiDocument/307803
- Law 50/2024 (DSA implementation): https://legislatie.just.ro/Public/DetaliiDocument/280046
- ANCOM, Digital Services Coordinator: https://www.ancom.ro/en/about-us/media-en/press-releases/what-is-ancoms-role-as-coordinator-of-digital-services/
- DSA Regulation (EU) 2022/2065: https://eur-lex.europa.eu/eli/reg/2022/2065/oj
- P2B Regulation (EU) 2019/1150: https://eur-lex.europa.eu/eli/reg/2019/1150/oj
- GDPR Regulation (EU) 2016/679: https://eur-lex.europa.eu/eli/reg/2016/679/oj
- Romanian Law 190/2018: https://www.dataprotection.ro/index.jsp?lang=en&page=Legea_nr_190_2018
- Law 506/2004, Art. 4(5) (terminal equipment/cookies): https://legislatie.juridice.ro/act/7af250b83bf6
- Law 209/2019 (payment services, consolidated from 5 March 2026): https://legislatie.juridice.ro/act/865d5480be0c
- OUG 120/2021 (RO e-Factura), including OUG 89/2025 amendment effective 1 January 2026: https://legislatie.juridice.ro/act/6eef8fcf79fa
- ANAF DAC7 portal and implementing acts: https://www.anaf.ro/anaf/internet/ANAF/asistenta_contribuabili/AEOI/directiva_dac7
- ANAF DAC7 guidance: https://static.anaf.ro/static/10/Anaf/AsistentaContribuabili_r/AEOI/GhidDAC7.pdf
- EU 2026 Romania e-invoicing country sheet: https://ec.europa.eu/digital-building-blocks/sites/spaces/einvoicingCFS/pages/956171302/2026%2BRomania%2B2026%2BeInvoicing%2BCountry%2BSheet

**Source-control note:** verify the consolidated version and amendments of every Romanian enactment again immediately before publication. The register is deliberately conservative where applicability depends on the final company, provider types, transaction structure or actual code.


## 2B. Additional controls now included in this draft

- Provider registration requires company identity, CUI, registered address, business phone, Trade Register number and an explicit declaration that the provider acts as a professional trader and offers lawful services.
- New providers remain pending. Existing providers default to `legacy_unverified`. An administrator cannot approve a provider unless the mandatory company fields and self-certification are present, and must record a review note plus a public HTTPS source and check date.
- Public offer queries require an active, verified, self-certified provider. The UI no longer falls back to bundled synthetic/demo offers if the API is empty or unavailable; it fails closed and displays that verified offers will appear after approval.
- Verified provider business identity and trader status are displayed on offer detail and checkout. Category pages disclose the actual current ordering: internal ID descending, fixed featured-category order, no paid placements or weighted score.
- Provider-verification schema migrations 027/028 and consumer-withdrawal migration 029 are included in the draft migration/deploy workflows. They are not applied to production while this PR remains unmerged.
- Provider identity processing is disclosed in the privacy policy. Business telephone placeholders have been added to the operator legal identity blocks.

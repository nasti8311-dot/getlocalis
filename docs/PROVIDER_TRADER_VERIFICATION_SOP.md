# Provider trader-verification operating procedure

**Status:** Internal launch draft. This procedure is an operational control, not legal advice or a conclusion that FiiViu has satisfied every applicable trader-verification obligation. Obtain Romanian/EU legal review before production use.

## 1. Scope and principle

Every provider must have an explicit `verified` status before its offers can be publicly listed, shown as available, or booked. Registration, a signed partner contract, an email address, or a provider's self-certification is not proof of company identity or authority to offer a regulated service.

Existing records default to `legacy_unverified`. Never bulk-mark existing providers as verified. Do not treat missing data as a pass.

## 2. Provider submission

The provider supplies and confirms:

- Legal company / trader name and Romanian CUI (or an appropriate identifier for a non-Romanian trader).
- Registered office address, postal code, city and country.
- Legal representative.
- Trade Register number where applicable.
- Business contact phone and email.
- VAT number if applicable.
- Self-certification that the submitted data is accurate and that required licences, qualifications, permits and insurance are held before an offer is published.

The provider profile endpoint is authenticated and bound to the provider session. It does not accept a provider reference from the browser as authority to edit another account. Updating a profile returns the provider to `pending` and creates an audit event; previously approved offers are hidden by the public verification gate until re-review.

Do not collect identity-card scans, personal identity numbers, bank details, or other documents through the profile form. If additional evidence is legally necessary, use a separately approved secure collection channel and document its access and retention controls first.

## 3. Reviewer checklist

For each provider, an authorized administrator must:

1. Match the legal name and CUI against an authoritative company register.
2. Check that the company is active and not dissolved / struck off, and record the date and source of the check.
3. Match the registered office and trade-register number where available.
4. Confirm the named representative's authority using appropriate authoritative records or evidence.
5. Check VAT status only where relevant; record the source and result rather than treating VAT registration as a universal requirement.
6. Review the provider's proposed activity and identify licences, professional qualifications, permits, safety requirements or insurance that may apply. Escalate uncertain or regulated activities for specialist review.
7. Confirm a working business contact channel.
8. Record a concise, factual review note. Do not include unnecessary personal data or copies of identity documents in the note.

A reviewer must not approve a provider solely because all form fields are populated. If a source is unavailable, information conflicts, or the activity needs specialist review, leave the provider pending and record the reason.

## 4. Decision handling

- **Verified:** only after all applicable checks are complete and documented. The admin decision creates an audit event.
- **Rejected:** state the factual reason and deactivate currently active offers. Do not delete booking, contract, payment or audit history.
- **Pending:** use when evidence is incomplete, a source cannot be checked, or legal / specialist escalation is required.

A provider that corrects its details must resubmit. Any change to company identity data requires a new review. A re-approved provider's offers should still pass the ordinary offer-content approval workflow; verification does not itself approve offers.

## 5. Evidence and audit record

For each decision record only:

- Provider reference.
- Reviewer identity (the admin account identity, not a generic shared label, should be captured before go-live).
- Decision and UTC timestamp.
- Sources checked, access date, relevant register identifiers and result.
- Which activity-specific licences or evidence were checked, if applicable.
- Concise decision rationale and any follow-up required.

The application stores the decision, note, actor label and timestamp, plus a structured source label, public HTTPS URL, check date and optional expiry date linked to the decision event. URLs are stored without query strings or fragments. Do not put credentials, private portal links, identity documents or unnecessary personal data in a source URL. A single source entry is currently captured per decision; reviewers must describe any additional cross-checks concisely in the review note. Reviewer-specific identity and a separate escalation workflow are still not implemented. The application stores the URL as an audit reference only; it does not fetch, crawl, or certify the source content. The reviewer must independently open the authoritative register, confirm the record and capture the result in the review note. A syntactically valid public URL is not evidence that the underlying claim is true.

## 6. Re-checks and changes

Re-check when a provider changes its legal name, CUI, registered office, representative, legal form, activity category, or licence status; when a complaint or credible risk signal is received; and at a periodic interval set by counsel / compliance. The interval must be defined before launch rather than invented in this draft.

## 7. Data minimisation and retention

Do not upload or retain evidence that is not necessary. Restrict access to the admin directory and verification records. Keep factual notes, avoid special-category or unrelated personal data, and do not copy full registry pages into free-text notes.

**Retention period is intentionally unset.** Before go-live, the controller must approve a retention schedule that distinguishes provider identity / verification evidence, contract acceptance, audit logs, booking records, accounting records and security logs; defines the legal basis and retention trigger for each; and documents deletion / restriction procedures. Do not infer a retention period from this draft.

## 8. Go-live gates

- Romanian counsel reviews the provider role, trader-verification duties, activity-specific requirements, notice wording and evidence requirements.
- Reviewer access is individual, least-privilege and auditable; no shared admin credentials.
- Reviewer identity is stored on each decision.
- Structured public source, check date and any evidence expiry are recorded for each decision.
- A retention/deletion schedule and secure evidence channel are approved.
- Existing providers are contacted and verified individually; no automatic grandfathering.
- Test one pending, one verified, one rejected, and one resubmitted provider in a non-production environment.
- Confirm that unverified providers cannot appear in public catalog, availability, direct booking, checkout or any alternate listing route.

## 9. Production inventory note

The inventory performed during preparation found four provider records and five active offers. Three of the four records lacked a company name, CUI and legal representative in the legacy fields. These are data-quality observations, not findings that the businesses are invalid. No production provider or offer records were changed by the inventory.

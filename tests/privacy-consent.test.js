import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = path => fs.readFileSync(path, "utf8");

test("public storefront has an accessible multilingual consent manager", () => {
  const app = read("assets/js/fiiviu-consent.js");
  const home = read("index.html");
  const cookies = read("legal/politica-cookie.html");

  for (const phrase of ["Accept all", "Reject all", "Alle akzeptieren", "Alle ablehnen", "Acceptă toate", "Respinge toate"]) {
    assert.ok(app.includes(phrase), "missing consent action: " + phrase);
  }
  assert.match(app, /fiiviu_consent_v1/);
  assert.match(app, /statistics:\s*false/);
  assert.match(app, /marketing:\s*false/);
  assert.match(app, /openSettings\(\)/);
  assert.match(home, /\/assets\/js\/fiiviu-consent\.js/);
  assert.match(cookies, /de:\s*\{/);
  assert.match(cookies, /en:\s*\{/);
  assert.match(cookies, /ro:\s*\{/);
});

test("Stripe.js is loaded only after the booking payment flow starts", () => {
  const home = read("index.html");
  assert.doesNotMatch(home, /<script\s+src=["']https:\/\/js\.stripe\.com\/v3\//i);
  assert.match(home, /async function ensureStripeLoaded\(\)/);
  assert.match(home, /await ensureStripeLoaded\(\)/);
  assert.match(home, /script\.src = "https:\/\/js\.stripe\.com\/v3\//);
});

test("consent manager is available across booking, partner, provider and legal surfaces", () => {
  for (const path of [
    "index.html",
    "booking.html",
    "booking-verification.html",
    "cancel.html",
    "anbieter-register.html",
    "partner-werden.html",
    "partner.html",
    "provider.html",
    "organizer-admin.html",
    "legal/impressum.html",
    "legal/index.html",
    "legal/politica-cookie.html",
    "legal/politica-de-confidentialitate.html",
    "legal/termeni-si-conditii.html",
    "legal/anulare-si-rambursare.html"
  ]) {
    assert.match(read(path), /\/assets\/js\/fiiviu-consent\.js/, "missing consent controls on " + path);
  }
});

test("privacy policy contains current multilingual retention and transfer disclosures", () => {
  const policy = read("legal/politica-de-confidentialitate.html");
  assert.ok(policy.includes("Letzte Aktualisierung: 30. Dezember 2026"));
  assert.ok(policy.includes("Last updated: 30 December 2026"));
  assert.ok(policy.includes("Ultima actualizare: 30 decembrie 2026"));
  assert.match(policy, /Art\. 25 des rumänischen Gesetzes Nr\. 82\/1991/);
  assert.match(policy, /Article 25 of Romanian Law No\. 82\/1991/);
  assert.match(policy, /content\.en\.sections=/);
  assert.match(policy, /content\.ro\.sections=/);
});


test("affiliate application requires and records explicit agreement acceptance", () => {
  const application = read("partner-werden.html");
  const worker = read("worker.js");
  const agreement = read("legal/affiliate-bedingungen.html");
  const dashboard = read("partner.html");
  const privacy = read("legal/politica-de-confidentialitate.html");
  const migration = read("migrations/023_affiliate_contract_acceptance.sql");
  const deploy = read(".github/workflows/deploy-production.yml");
  const migrationWorkflow = read(".github/workflows/apply-booking-email-migration.yml");
  assert.match(application, /name="affiliateTermsAccepted" value="yes"/);
  assert.match(application, /termeni-afiliere\?lang=ro/);
  assert.match(worker, /body\.privacyNoticeAcknowledged[^\n]*!==["']yes["']/);
  assert.match(worker, /body\.affiliateTermsAccepted[^\n]*!==["']yes["']/);
  assert.match(worker, /INSERT INTO affiliate_contract_acceptances/);
  assert.match(worker, /affiliateContractVersion="affiliate-v1\.0-2026-11-07"/);
  assert.match(worker, /affiliate_contract_accepted_at/);
  assert.match(worker, /affiliateContractBlobSha=/);
  assert.match(migration, /contract_blob_sha TEXT NOT NULL/);
  assert.ok(migrationWorkflow.includes("--file migrations/023_affiliate_contract_acceptance.sql"));
  assert.match(deploy, /FROM affiliate_contract_acceptances LIMIT 0/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS affiliate_contract_acceptances/);
  assert.match(agreement, /5%/);
  assert.match(agreement, /14 Tage/);
  assert.match(agreement, /14 zile/);
  assert.match(agreement, /14 days/);
  assert.match(agreement, /No permanent cookie attribution/);
  assert.match(agreement, /Plățile nu sunt efectuate automat/);
  assert.match(dashboard, /Rezervări plătite cu succes/);
  assert.match(dashboard, /Plățile sunt procesate manual/);
  assert.match(privacy, /Browser-User-Agent/);
  assert.match(privacy, /browser user-agent/);
  assert.match(privacy, /identificatorul browserului/);
});


test("privacy disclosures match deployed processors and external resources", () => {
  const privacy = read("legal/politica-de-confidentialitate.html");
  const cookies = read("legal/politica-cookie.html");
  const worker = read("worker.js");
  const consent = read("assets/js/fiiviu-consent.js");

  for (const phrase of ["Cloudflare R2", "Resend is the primary service", "EmailJS is not enabled", "Flickr", "public translation APIs"]) {
    assert.ok(privacy.includes(phrase), "privacy notice missing: " + phrase);
  }
  for (const phrase of ["live.staticflickr.com", "regardless of your consent-banner choice", "cdn.tailwindcss.com", "cdn.jsdelivr.net"]) {
    assert.ok(cookies.includes(phrase), "cookie policy missing: " + phrase);
  }
  assert.match(consent, /technical resources from external providers may load regardless of your choice/i);
  assert.doesNotMatch(worker, /translate\.googleapis\.com|api\.mymemory\.translated\.net|translate\.argosopentech\.com|libretranslate\.de/i);
});

test("customer and provider terms are complete in German, English and Romanian", () => {
  const customer = read("legal/termeni-si-conditii.html");
  const provider = read("legal/termeni-furnizori.html");
  assert.match(customer, /common\.en\.sections=\[/);
  assert.match(customer, /common\.ro\.sections=\[/);
  assert.match(customer, /de:\{title:/);
  assert.match(provider, /c\.en\.s\.push\(\["19\. Tax cooperation and platform reporting/);
  assert.match(provider, /c\.ro\.s\.push\(\["19\. Cooperare fiscală/);
  assert.match(provider, /c\.de\.s\.push\(\["19\. Steuerliche Mitwirkung/);
  for (const phrase of ["20%","80%","DAC7","Trade Register number"]) assert.ok(customer.includes(phrase) || provider.includes(phrase), "missing legal term: "+phrase);
  assert.match(provider, /c\.en\.s\.push\(\["14\. Provider account and listings/);
  assert.match(provider, /c\.ro\.s\.push\(\["14\. Contul furnizorului/);
});

test("operator identity remains a clear pre-launch placeholder, not a guessed address", () => {
  const notice = read("legal/impressum.html");
  const cancellation = read("legal/anulare-si-rambursare.html");
  assert.match(notice, /\{\{REGISTERED_OFFICE_ADDRESS\}\}/);
  assert.match(cancellation, /\{\{REGISTERED_OFFICE_ADDRESS\}\}/);
  assert.doesNotMatch(notice, /Sitz: București, Rumänien/);
  assert.doesNotMatch(cancellation, /cu sediul în București/);
});

test("cancellation and refund policy is multilingual and distinguishes provider refunds", () => {
  const policy = read("legal/anulare-si-rambursare.html");
  assert.match(policy, /ro:\{title:/);
  assert.match(policy, /de:\{title:/);
  assert.match(policy, /en:\{title:/);
  assert.match(policy, /mindestens 24 Stunden/);
  assert.match(policy, /at least 24 hours/);
  assert.match(policy, /cel puțin 24 de ore/);
  assert.match(policy, /refunded by the provider/i);
  assert.match(policy, /furnizorul trebuie să ramburseze/i);
  assert.match(policy, /erstattet der Anbieter/i);
});

test("provider registration accepts and snapshots contract v1.3", () => {
  const registration = read("anbieter-register.html");
  const entry = read("worker-entry.js");
  const terms = read("legal/termeni-furnizori.html");
  assert.match(registration, /versiunea v1\.3 din 30\.12\.2026/);
  assert.match(registration, /nu reprezintă un avans încasat în numele meu/);
  assert.match(entry, /const contractVersion="v1\.3"/);
  assert.match(entry, /buildProviderContractSnapshotV13\(/);
  assert.match(entry, /if \(version === "v1\.3"\)/);
  assert.match(entry, /19\. Cooperare fiscala si raportarea platformei \(DAC7\)/);
  assert.match(entry, /20\. Versiunea contractului: v1\.3/);
  assert.match(terms, /Contract version and electronic acceptance/);
  assert.match(terms, /Versiunea contractului și acceptarea electronică/);
});

test("provider onboarding stays closed until official operator identity is configured", () => {
  const entry = read("worker-entry.js");
  assert.match(entry, /LEGAL_ENTITY_NAME/);
  assert.match(entry, /LEGAL_ENTITY_ADDRESS/);
  assert.match(entry, /LEGAL_ENTITY_CUI/);
  assert.match(entry, /LEGAL_ENTITY_REGISTRATION_NUMBER/);
  assert.match(entry, /Înregistrarea furnizorilor va fi activată după înregistrarea juridică/);
});

test("multilingual customer terms provide a DSA illegal-content notice channel", () => {
  const terms = read("legal/termeni-si-conditii.html");
  assert.match(terms, /Meldung rechtswidriger Inhalte/);
  assert.match(terms, /notices of illegal content/);
  assert.match(terms, /notificarea conținutului ilegal/);
  assert.match(terms, /info@fiiviu\.ro/);
  assert.match(terms, /genaue URL oder den Fundort/);
  assert.match(terms, /exact URL or location/);
  assert.match(terms, /adresa URL exactă/);
});

test("provider-facing 20/80 copy describes a customer-paid platform fee, never a provider deposit", () => {
  const registration = read("anbieter-register.html");
  const dashboard = read("provider.html");
  const verification = read("booking-verification.html");
  assert.match(registration, /20% taxă de platformă plătită de client/);
  assert.match(registration, /nu datorezi FiiViu un comision separat/);
  assert.doesNotMatch(registration, /20% avans|avansul de 20%|comisionul de 20%/i);
  assert.match(dashboard, /Taxă platformă online \(20 %\)/);
  assert.match(dashboard, /Taxa online de platformă de 20% va fi rambursată/);
  assert.doesNotMatch(dashboard, /Avans online|Avansul de 20%/);
  assert.match(verification, /an FiiViu gezahlte Plattformgebühr/);
  assert.match(verification, /online fee paid to FiiViu/);
  assert.match(verification, /taxa online plătită către FiiViu/);
});


test("customer expressly requests immediate platform service and the acknowledgement is recorded", () => {
  const page = read("index.html");
  const marketplace = read("marketplace-entry.js");
  const worker = read("worker-entry.js");
  const privacy = read("legal/politica-de-confidentialitate.html");
  assert.match(page, /id="platform-service-acceptance" required/);
  assert.match(page, /platformServiceImmediatePerformanceRequested: true/);
  assert.match(page, /platformServiceWithdrawalAcknowledged: true/);
  assert.match(marketplace, /body\.platformServiceImmediatePerformanceRequested!==true/);
  assert.match(marketplace, /body\.platformServiceWithdrawalAcknowledged!==true/);
  assert.match(marketplace, /body\.platformServiceConsentAt=new Date\(\)\.toISOString\(\)/);
  assert.match(worker, /metadata\[customer_terms_version\]/);
  assert.match(worker, /metadata\[platform_service_start_requested\]/);
  assert.match(worker, /metadata\[platform_service_withdrawal_acknowledged\]/);
  assert.match(worker, /metadata\[platform_service_consent_at\]/);
  assert.match(privacy, /server-generated timestamp/);
  assert.match(privacy, /marcaj temporal generat de server/);
  assert.match(privacy, /serverseitigen Zeitstempel/);
});


test("customer checkout records express immediate platform-service consent before payment", () => {
  const home = read("index.html");
  const worker = read("worker-entry.js");
  assert.match(home, /id="platform-service-acceptance"[^>]*required/);
  assert.match(home, /platformServiceImmediatePerformanceRequested:\s*true/);
  assert.match(home, /platformServiceWithdrawalAcknowledged:\s*true/);
  assert.match(home, /platformServiceConsentAt:\s*new Date\(\)\.toISOString\(\)/);
  assert.match(home, /customerTermsVersion:\s*"2026-12-30"/);
  assert.match(worker, /data\.platformServiceImmediatePerformanceRequested!==true/);
  assert.match(worker, /data\.platformServiceWithdrawalAcknowledged!==true/);
  assert.match(worker, /metadata\[platform_service_start_requested\]/);
  assert.match(worker, /metadata\[platform_service_withdrawal_acknowledged\]/);
  assert.match(worker, /metadata\[platform_service_consent_at\]/);
});


test("public affiliate agreement aliases keep identical DE/EN/RO contract text", () => {
  const canonical = read("legal/termeni-afiliere.html");
  const legacy = read("legal/affiliate-bedingungen.html");
  const extractContract = source => {
    const match = source.match(/const content=\{([\s\S]*?)\n\};/);
    assert.ok(match, "affiliate contract content object must exist");
    return match[1].replace(/\s+/g, " ").trim();
  };
  assert.equal(
    extractContract(canonical),
    extractContract(legacy),
    "affiliate agreement translations and clauses must not drift between public URLs"
  );
});

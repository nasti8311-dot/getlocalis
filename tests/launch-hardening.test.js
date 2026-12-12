import { calculateSettlementReleaseAt, releaseDueProviderSettlements } from "../stripe-webhook.js";
import { getCancellationState, parseBookingDateTime } from "../worker-entry.js";
import { providerLoginRateLimitKeys } from "../provider-auth.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (path) => fs.readFileSync(path, "utf8");

test("Stripe webhook claims events atomically", () => {
  const source = read("stripe-webhook.js");
  assert.match(source, /INSERT\s+OR\s+IGNORE\s+INTO\s+stripe_webhook_events/);
  assert.match(source, /duplicate:\s*true/);
  assert.match(source, /DELETE\s+FROM\s+stripe_webhook_events\s+WHERE\s+event_id\s*=/);
});

test("refund reconciliation is wired to settlement ledger", () => {
  const source = read("stripe-webhook.js");
  assert.match(source, /syncChargeRefunds\(env,\s*(?:latest)?ChargeId\)/);
  assert.match(source, /stripe_refund_events/);
  assert.match(source, /applyRefundToSettlement\(env,\s*paymentIntentId\)/);
  assert.match(source, /reverseProviderTransfer\(env,\s*settlement\.provider_transfer_id/);
  assert.match(source, /settlement_status\s*=\s*['"]refunded['"]/);
});

test("settlement creation keeps existing rows pending and release-dated", () => {
  const source = read("stripe-webhook.js");
  assert.match(source, /settlement_status\s*=\s*['"]pending['"]/);
  assert.match(source, /release_at/);
  assert.doesNotMatch(
    source,
    /UPDATE\s+booking_settlements\s+SET[^;]*settlement_status\s*=\s*['"]ready['"]/is
  );
});

test("booking cancellation is race-protected and idempotent", () => {
  const source = read("worker-entry.js");
  assert.match(source, /status\s*=\s*['"]cancellation_processing['"]/);
  assert.match(source, /status\s*=\s*['"]confirmed['"]\s+AND\s+payment_status\s*=\s*['"]paid['"]/);
  assert.match(source, /fiiviu-cancel-/);
  assert.match(source, /status\s*=\s*['"]cancelled['"],\s*payment_status\s*=\s*['"]refunded['"]/);
  assert.match(source, /status\s*=\s*['"]confirmed['"]/);
});

test("runtime schema evolution is not used by launch paths", () => {
  for (const path of [
    "stripe-webhook.js",
    "worker-entry.js",
    "marketplace-entry.js",
    "secure-entry.js"
  ]) {
    const source = read(path);
    assert.doesNotMatch(
      source,
      /\bALTER\s+TABLE\b/i,
      path + " still contains runtime ALTER TABLE"
    );
  }
});

test("system event audit does not create runtime D1 schema", () => {
  const source = read("worker-entry.js");
  assert.doesNotMatch(source, /CREATE TABLE IF NOT EXISTS system_events/i);
  assert.doesNotMatch(source, /CREATE INDEX IF NOT EXISTS idx_system_events/i);
  assert.doesNotMatch(source, /ensureSystemEventsTable/);
  assert.match(source, /FROM stripe_webhook_events ORDER BY id DESC LIMIT 1/);
});


test("production D1 audit workflow checks migration history", () => {
  const source = read(".github/workflows/audit-d1-schema.yml");
  assert.match(source, /SELECT \* FROM d1_migrations ORDER BY id/);
  assert.match(source, /Inspect production D1 schema/);
});

test("launch paths do not mutate D1 schema at request time", () => {
  for (const path of [
    "stripe-webhook.js",
    "worker-entry.js",
    "marketplace-entry.js",
    "secure-entry.js",
    "provider-auth.js"
  ]) {
    const source = read(path);
    assert.doesNotMatch(source, /\bCREATE\s+(?:TABLE|INDEX)\s+IF\s+NOT\s+EXISTS\b/i, path + " still contains runtime CREATE IF NOT EXISTS");
    assert.doesNotMatch(source, /\bALTER\s+TABLE\b/i, path + " still contains runtime ALTER TABLE");
  }
  const migrations = read("migrations/009_launch_runtime_schemas.sql") + read("migrations/010_legacy_partner_schema.sql");
  assert.match(migrations, /CREATE TABLE IF NOT EXISTS bookings/);
  assert.match(migrations, /CREATE TABLE IF NOT EXISTS experiences/);
  assert.match(migrations, /CREATE TABLE IF NOT EXISTS partner_sessions/);
  assert.match(read("migrations/003_settlement_ledger.sql"), /CREATE TABLE IF NOT EXISTS stripe_webhook_events/);
  const settlementMigration = read("migrations/011_settlement_runtime_fields.sql");
  for (const column of ["provider_ref","provider_name","release_at","settlement_error","settlement_test_transfer_id","settlement_last_attempt_at"]) {
    assert.match(settlementMigration, new RegExp("ADD COLUMN " + column));
  }
  const directPaymentMigration = read("migrations/012_fiiviu_direct_provider_payment.sql");
  for (const column of ["total_amount_cents","fiiviu_fee_cents","provider_due_cents","payment_model","cancellation_reason","provider_ref"]) {
    assert.match(directPaymentMigration, new RegExp("ADD COLUMN " + column));
  }
  assert.match(read("marketplace-entry.js"), /Experiences schema is incomplete/);
});


test("20/80 checkout prices the experience in the marketplace layer and validates the handoff", () => {
  const marketplace = read("marketplace-entry.js");
  const worker = read("worker-entry.js");
  assert.match(marketplace, /const totalAmount=unitPrice\*guests/);
  assert.match(marketplace, /const fiiviuFeeAmount=Math\.round\(totalAmount\*0\.20\)/);
  assert.match(marketplace, /body\.amount=fiiviuFeeAmount/);
  assert.match(marketplace, /body\.totalAmountCents=totalAmount/);
  assert.match(marketplace, /body\.paymentModel="fiiviu_fee_20_direct_80"/);
  assert.match(worker, /Unsupported payment model/);
  assert.match(worker, /amount !== fiiviuFeeCents/);
  assert.match(worker, /totalAmountCents !== fiiviuFeeCents \+ providerDueCents/);
  assert.match(worker, /\["eur","ron","usd","gbp"\]\.includes\(currency\)/);
  assert.doesNotMatch(worker, /SELECT o\.id,o\.provider_ref,o\.title,o\.price_cents,o\.currency/);
  assert.match(marketplace, /Ein gültiges Buchungsdatum und eine gültige Uhrzeit sind erforderlich/);
});

test("homepage rounds converted RON to whole Lei and EUR to ten cents", () => {
  const html = read("index.html");
  assert.ok(html.includes("let wasConverted = false"));
  assert.ok(html.includes("wasConverted = true"));
  assert.ok(html.includes("? Math.round(displayAmount)"));
  assert.ok(html.includes("Math.round(displayAmount * 10) / 10"));
  assert.ok(html.includes("minimumFractionDigits: wasConverted ? 0 : 2"));
  assert.ok(html.includes("maximumFractionDigits: wasConverted ? 0 : 2"));
  assert.ok(html.includes("currency: displayCurrency"));
});

test("homepage applies the selected EUR/RON display currency to every offer", () => {
  const html = read("index.html");
  assert.match(html, /const selectedCurrency = String\(currentCurrency \|\| "EUR"\)\.toUpperCase\(\)/);
  assert.match(html, /sourceCurrency === "EUR" && selectedCurrency === "RON"/);
  assert.match(html, /displayAmount = numericAmount \* currencyRates\.RON/);
  assert.match(html, /sourceCurrency === "RON" && selectedCurrency === "EUR"/);
  assert.match(html, /displayAmount = numericAmount \/ currencyRates\.RON/);
  assert.match(html, /displayCurrency === "RON"/);
  assert.match(html, /formatPrice\(item\.price, item\.currency\)/);
  assert.match(html, /currencyRates\.RON/);
});

test("provider listings default to EUR and optionally preserve RON", () => {
  const page = read("provider.html");
  const worker = read("worker-entry.js");
  assert.ok(page.includes('id="expCurrency"'));
  assert.ok(page.includes('<option value="eur" selected>EUR €</option>'));
  assert.ok(page.includes('<option value="ron">RON lei</option>'));
  assert.match(page, /document\.getElementById\('expCurrency'\)\.value='eur'/);
  assert.match(page, /document\.getElementById\('expCurrency'\)\.value=String\(offer\.currency\|\|'eur'\)\.toLowerCase\(\)/);
  assert.match(page, /currency:document\.getElementById\('expCurrency'\)\.value/);
  assert.match(page, /savedCurrency=payload\.currency\.toUpperCase\(\)/);
  assert.match(worker, /const currency=String\(body\.currency\|\|"eur"\)\.toLowerCase\(\)/);
  assert.match(worker, /!\["eur","ron"\]\.includes\(currency\)/);
  assert.match(worker, /priceCents<250/);
});

test("homepage sends no client-priced amount and preserves the source offer ID", () => {
  const html = read("index.html");
  assert.match(html, /sourceOfferId: offer\.source === "experience" \? "" : String\(offer\.id \|\| ""\)/);
  assert.match(html, /offerId: String\(item\.sourceOfferId/);
  assert.doesNotMatch(html, /paymentModel: "fiiviu_fee_20_direct_80"/);
  assert.doesNotMatch(html, /amount: Math\.round\(amountEUR \* 100\)/);
  assert.doesNotMatch(html, /currency: "eur"/);
  assert.match(html, /<html lang="ro">/);
  assert.match(html, /params\.get\("lang"\) \|\| "ro"/);
  assert.match(html, /id="legal-acceptance" required/);
  assert.match(html, /privacy_checkout_notice:/);
  assert.match(html, /privacy_checkout_notice: 'Informații despre prelucrarea datelor tale personale/);
  assert.doesNotMatch(html, /legal_acceptance:[^\n]*Politica de confidențialitate/);
  assert.match(html, /pay_book: "Plătește 20% acum – comandă cu obligație de plată"/);
});

test("provider self-registration requires explicit contract acceptance and stores v1.2 evidence", () => {
  const worker = read("worker-entry.js");
  const page = read("anbieter-register.html");
  const terms = read("legal/anbieter-bedingungen.html");
  const migration = read("migrations/018_provider_self_registration_contracts.sql");
  assert.match(worker, /url\.pathname === "\/api\/provider-register"/);
  assert.match(worker, /body\.accept_contract!==true/);
  assert.match(worker, /contractVersion="v1\.2"/);
  assert.match(worker, /buildProviderContractSnapshotV12/);
  assert.match(worker, /Denumire completa: ____________________/);
  assert.match(worker, /Numar Registrul Comertului: ____________________/);
  assert.match(worker, /Cod TVA \(daca exista\): ____________________/);
  assert.match(worker, /attachments:\[\{filename:"FiiViu-Contract-Parteneriat-v1\.2\.pdf",content:pdf\}\]/);
  assert.match(worker, /\["v1\.0","v1\.1","v1\.2"\]/);
  assert.match(worker, /hashProviderSession\(snapshot\) !== String\(row\.contract_sha256/);
  assert.match(page, /accept_contract:document\.getElementById\('acceptContract'\)\.checked/);
  assert.match(page, /id="acceptContract" name="accept_contract" type="checkbox" required/);
  assert.doesNotMatch(page, /type="checkbox" checked disabled/);
  assert.match(page, /versiunea v1\.2/);
  assert.match(terms, /20% din prețul total/);
  assert.match(terms, /taxe de înregistrare, configurare, listare, lunare sau abonament/);
  assert.match(terms, /avansul online de 20% este rambursat integral/);
  assert.match(terms, /suporturi cu cod QR/);
  assert.match(terms, /\[VOLLSTÄNDIGER JURISTISCHER FIRMENNAME\]/);
  assert.match(terms, /\[ONRC-NUMMER\]/);
  assert.match(terms, /\[FULL LEGAL COMPANY NAME\]/);
  assert.match(terms, /\[DENUMIREA JURIDICĂ COMPLETĂ\]/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS vendor_contract_logs/);
  assert.match(migration, /ALTER TABLE providers ADD COLUMN company_name/);
  assert.match(migration, /pay_on_site_cash/);
  assert.match(migration, /pay_on_site_card/);
});

test("provider registration routes are reachable while the public catalog is gated", () => {
  const secure = read("secure-entry.js");
  assert.ok(secure.includes('url.pathname === "/api/provider-register"'));
  assert.ok(secure.includes('"/anbieter/register"'));
  assert.ok(secure.includes('"/anbieter/login"'));
  assert.ok(secure.includes('"/anbieter/dashboard"'));
  const deploy = read(".github/workflows/deploy-production.yml");
  assert.ok(deploy.includes("Verify production D1 schema (read-only)"));
  assert.ok(deploy.includes("SELECT capacity,duration,availability_rules"));
  assert.ok(!deploy.includes("ALTER TABLE"));
  assert.ok(!deploy.includes("UPDATE experiences"));
  assert.ok(!deploy.includes("UPDATE offers"));
});

test("server-side files are excluded from Cloudflare Static Assets", () => {
  const ignore = read(".assetsignore");
  for (const path of [
    "secure-entry.js",
    "marketplace-entry.js",
    "worker-entry.js",
    "worker.js",
    "stripe-webhook.js",
    "provider-auth.js",
  ]) {
    assert.match(
      ignore,
      new RegExp("^" + path.replace(".", "\\.") + "$", "m")
    );
  }
});


test("public static pages never embed a Stripe secret key", () => {
  const source = read("index.html");
  const provider = read("provider.html");
  const admin = read("organizer-admin.html");
  for (const html of [source, provider, admin]) {
    assert.doesNotMatch(html, /sk_(?:test|live)_[A-Za-z0-9]+/);
    assert.doesNotMatch(html, /STRIPE_SECRET_KEY/);
  }
});

test("settlement release helper resolves to experience start", () => {
  assert.equal(
    calculateSettlementReleaseAt("2030-06-15", "14:30"),
    "2030-06-15 11:30:00.000"
  );
});

test("cancellation policy enforces the 24-hour boundary", () => {
  const future = parseBookingDateTime("2030-06-15", "14:30");
  const past = parseBookingDateTime("2020-06-15", "14:30");
  assert.ok(future instanceof Date);
  assert.ok(past instanceof Date);
  assert.equal(getCancellationState({ booking_date: "2030-06-15", booking_time: "14:30" }).allowed, true);
  assert.equal(getCancellationState({ booking_date: "2020-06-15", booking_time: "14:30" }).allowed, false);
  assert.equal(getCancellationState({ booking_date: "not-a-date", booking_time: "14:30" }).allowed, false);
});


test("legacy partner token endpoint is disabled", () => {
  const source = read("worker.js");
  const start = source.indexOf('if (url.pathname === "/api/admin/partner-token")');
  const end = source.indexOf('if (url.pathname === "/api/admin/partners")', start);
  const block = source.slice(start, end);
  assert.match(block, /Legacy partner token endpoint disabled/);
  assert.ok(block.includes("},410,corsHeaders);"));
  assert.doesNotMatch(block, /generatePartnerToken\\(\\)/);
  assert.doesNotMatch(block, /INSERT INTO partner_auth_tokens/);
});

test("disabled manual payout route contains no executable Stripe transfer implementation", () => {
  const source = read("worker-entry.js");
  const start = source.indexOf("async function handleAdminProviderPayout");
  const end = source.indexOf("async function handleAdminResendConfirmation", start);
  const block = source.slice(start, end);
  const disabled = block.indexOf("Manual Organizer-Auszahlungen sind deaktiviert");
  assert.ok(disabled >= 0);
  const afterDisabled = block.slice(disabled);
  assert.doesNotMatch(afterDisabled, /api\/v1\/transfers/);
  assert.doesNotMatch(afterDisabled, /Idempotency-Key.*fiiviu-provider-payout/);
});

test("legacy manual payout path is disabled", () => {
  const source = read("worker-entry.js");
  assert.match(source, /Manual .*Auszahlungen sind deaktiviert/);
  assert.match(source, /}, 410\);/);
});

test("production settlement scheduler is configured", () => {
  const config = read("wrangler.jsonc");
  assert.match(config, /"crons"\s*:\s*\[\s*"\*\/15 \* \* \* \*"/);
  const source = read("secure-entry.js");
  assert.match(source, /async scheduled\(controller, env, ctx\)/);
  assert.match(source, /releaseDueProviderSettlements\(env\)/);
});

test("Stripe mode mismatch is guarded", () => {
  const source = read("worker-entry.js");
  assert.ok(source.includes("stripeSecretMode(env.STRIPE_SECRET_KEY)"));
  assert.ok(source.includes('configuredMode === "live"'));
  assert.ok(source.includes("eventHasValidMode"));
  assert.match(source, /mode mismatch/);
});

test("Stripe mode validation fails closed for missing, malformed, or mismatched mode", () => {
  const entry = read("worker-entry.js");
  const webhook = read("stripe-webhook.js");
  assert.ok(entry.includes('if (/^sk_test_[A-Za-z0-9]+$/.test(key)) return "test";'));
  assert.ok(entry.includes('if (/^sk_live_[A-Za-z0-9]+$/.test(key)) return "live";'));
  assert.ok(entry.includes('if (stripeSecretMode(env.STRIPE_SECRET_KEY) !== "test")'));
  assert.ok(entry.includes('paymentIntent.livemode !== (configuredStripeMode === "live")'));
  assert.ok(webhook.includes('!configuredMode || typeof event?.livemode !== "boolean"'));
  assert.ok(webhook.includes("if(!env.DB || !configuredMode)"));
});

test("Stripe booking webhooks require the FiiViu checkout marker", () => {
  const webhook = read("stripe-webhook.js");
  const entry = read("worker-entry.js");
  assert.match(webhook, /metadata(?:\?\.|\.)fiiviu_checkout/);
  assert.match(webhook, /settlement skipped/);
  assert.match(entry, /metadata\?\.fiiviu_checkout/);
  assert.match(entry, /booking finalization skipped/);
});

test("Stripe webhook rejects mode mismatch before ledger writes", () => {
  const source = read("stripe-webhook.js");
  assert.match(source, /const stripeSecretKey = String\(env\.STRIPE_SECRET_KEY \|\| ""\)\.trim\(\)/);
  assert.match(source, /typeof event\?\.livemode !== "boolean"/);
  assert.match(source, /configuredMode === "live"/);
  assert.match(source, /Stripe webhook mode mismatch/);
  const mismatch = source.indexOf("Stripe webhook mode mismatch; event rejected");
  const ledger = source.indexOf("INSERT OR IGNORE INTO stripe_webhook_events");
  assert.ok(mismatch >= 0 && ledger > mismatch);
});



test("marketplace PaymentIntent creation stays in the authenticated worker path", () => {
  const source = read("worker-entry.js");
  const start = source.indexOf('if (request.method === "POST" && url.pathname === "/api/create-payment-intent")');
  const end = source.indexOf('const response = await legacyWorker.fetch(request, env, ctx);', start);
  const block = source.slice(start, end);
  assert.ok(block.includes("https://api.stripe.com/v1/payment_intents"));
  for (const field of [
    "fiiviu_checkout","booking_id","experience_id","guests","offer_id",
    "customer_email","booking_date","booking_time","provider_connect_account_id"
  ]) {
    assert.ok(block.includes('metadata[' + field + ']'), field + " metadata missing");
  }
  assert.ok(block.includes("automatic_payment_methods[enabled]"));
});

test("marketplace entrypoint stays wired to the current worker implementation", () => {
  const source = read("marketplace-entry.js");
  assert.match(source, /import baseWorker from ["']\.\/worker-entry\.js["']/);
  assert.doesNotMatch(source, /worker-entry-v2\.js/);
});

test("marketplace checkout recalculates price and owns booking identity", () => {
  const source = read("marketplace-entry.js");
  assert.match(source, /const totalAmount=unitPrice\*guests/);
  assert.match(source, /body\.amount=fiiviuFeeAmount/);
  assert.match(source, /body\.bookingId\s*=\s*"FV-"/);
  assert.match(source, /crypto\.randomUUID\(\)/);
  assert.match(source, /provider_connect_account_id/);
});


test("marketplace webhook accepts valid direct 20/80 payments without Connect", () => {
  const source = read("marketplace-entry.js");
  assert.match(source, /directPaymentModel=String\(metadata\.payment_model\|\|""\)==="fiiviu_fee_20_direct_80"/);
  assert.match(source, /directPaymentModel\|\|validProviderConnectAccount/);
  assert.match(source, /Payment succeeded without a valid FiiViu marketplace checkout/);
  assert.match(source, /if\(\/\^acct_/);
});

test("20/80 marketplace checkout collects only the FiiViu fee and avoids Connect settlements", () => {
  const marketplace = read("marketplace-entry.js");
  const worker = read("worker-entry.js");
  const webhook = read("stripe-webhook.js");
  assert.match(marketplace, /Math\.round\(totalAmount\*0\.20\)/);
  assert.match(marketplace, /body\.providerDueCents=providerDueAmount/);
  assert.match(marketplace, /body\.paymentModel="fiiviu_fee_20_direct_80"/);
  assert.match(worker, /metadata\[payment_model\]/);
  assert.match(worker, /total_amount_cents/);
  assert.match(worker, /booking\.payment_model.*fiiviu_fee_20_direct_80/);
  assert.match(webhook, /directProviderPayment/);
  assert.match(webhook, /Stripe Connect settlement skipped/);
});

test("direct provider payment migration preserves legacy amount semantics", () => {
  const migration = read("migrations/012_fiiviu_direct_provider_payment.sql");
  for (const column of ["total_amount_cents","fiiviu_fee_cents","provider_due_cents","payment_model","cancellation_reason","provider_ref"]) {
    assert.match(migration, new RegExp("ADD COLUMN " + column));
  }
  assert.match(migration, /payment_model='legacy_connect'/);
});

test("paid booking finalization is idempotent and email-send guarded", () => {
  const source = read("worker-entry.js");
  const start = source.indexOf("async function finalizePaidBooking");
  const end = source.indexOf("async function sendProviderBookingNotification", start);
  const block = source.slice(start, end);
  assert.match(block, /ON CONFLICT\(payment_intent_id\) DO UPDATE/);
  assert.match(block, /confirmation_email_sent_at/);
  assert.match(block, /if \(!booking \|\| booking\.confirmation_email_sent_at\)/);
  assert.match(block, /confirmation_email_sent_at IS NULL/);
  assert.match(block, /sendProviderBookingNotification\(env, booking\)/);
  assert.match(block, /provider notification failure must never block the booking/i);
});

test("PaymentIntent carries complete FiiViu metadata at creation time", () => {
  const source = read("worker-entry.js");
  const createStart = source.indexOf('const params=new URLSearchParams();');
  const stripeCreate = source.indexOf('fetch("https://api.stripe.com/v1/payment_intents"', createStart);
  const createBlock = source.slice(createStart, stripeCreate);
  for (const field of [
    "fiiviu_checkout","booking_id","experience_id","customer_email","customer_phone",
    "customer_language","booking_date","booking_time","experience_name","provider_name",
    "meeting_point_name","meeting_address","meeting_city","meeting_country",
    "meeting_instructions","arrival_minutes_before","meeting_latitude","meeting_longitude",
    "provider_connect_account_id","provider_ref","payment_model","total_amount_cents",
    "fiiviu_fee_cents","provider_due_cents"
  ]) {
    assert.match(createBlock, new RegExp('metadata\\[' + field + '\\]'));
  }
  assert.doesNotMatch(createBlock, /updatePaymentIntentMetadata/);
  assert.match(source, /PaymentIntent is not a valid FiiViu checkout/);
});

test("direct booking finalization requires the PaymentIntent client secret", () => {
  const source = read("worker-entry.js");
  assert.match(source, /clientSecret = String\(body\?\.clientSecret \|\| body\?\.client_secret/);
  assert.match(source, /paymentIntent\?\.client_secret/);
  assert.match(source, /Payment confirmation credentials do not match/);
  const checkout = read("index.html");
  assert.match(checkout, /finalizedClientSecret/);
});


test("marketplace checkout rejects invalid or past booking times", () => {
  const source = read("marketplace-entry.js");
  assert.match(source, /Ein gültiges Buchungsdatum und eine gültige Uhrzeit sind erforderlich/);
  assert.match(source, /bookingStart\.getTime\(\)<=Date\.now\(\)/);
  assert.match(source, /Europe\/Bucharest/);
});


test("settlement release uses an atomic timestamp claim and restores pending on failure", () => {
  const source = read("stripe-webhook.js");
  assert.doesNotMatch(source, /settlement_status='releasing'/);
  assert.match(source, /settlement_last_attempt_at=CURRENT_TIMESTAMP/);
  assert.match(source, /settlement_last_attempt_at<=datetime\('now','-15 minutes'\)/);
  assert.match(source, /WHERE id=\? AND settlement_status='pending' AND provider_transfer_id IS NULL AND settlement_test_transfer_id IS NULL/);
  assert.match(source, /settlement_status='pending',settlement_error=.*WHERE id=\? AND settlement_status='pending'/);
  assert.match(source, /Idempotency-Key.*provider-transfer-\$\{paymentIntentId\}/s);
});

test("settlement release checks refunds before provider transfer", () => {
  const source = read("stripe-webhook.js");
  const claim = source.indexOf("settlement_last_attempt_at=CURRENT_TIMESTAMP");
  const transfer = source.indexOf("createProviderTransfer", claim);
  const refund = source.indexOf("Refund detected before provider transfer", claim);
  assert.ok(claim >= 0 && refund >= 0 && transfer > refund);
});


test("worker JSON responses do not default to wildcard CORS", () => {
  const source = read("worker-entry.js");
  const jsonStart = source.indexOf("function json(");
  const jsonEnd = source.indexOf("function isHtmlResponse", jsonStart);
  const block = source.slice(jsonStart, jsonEnd);
  assert.doesNotMatch(block, /Access-Control-Allow-Origin": "\*"/);
});

test("admin CORS is restricted to configured first-party origins", () => {
  const source = read("secure-entry.js");
  assert.match(source, /function getAdminCors\(request, env\)/);
  assert.match(source, /PUBLIC_APP_URL/);
  assert.ok(source.includes("https://fiiviu.ro"));
  assert.match(source, /headers\[\"Access-Control-Allow-Origin\"\] = origin/);
  assert.doesNotMatch(source, /const CORS = \{[\\s\\S]*Access-Control-Allow-Origin.*\*.*\}/);
});

test("provider sessions do not accept bearer tokens", () => {
  const source = read("provider-auth.js");
  const start = source.indexOf("export function providerSessionFromRequest");
  const end = source.indexOf("export async function createProviderSession", start);
  const block = source.slice(start, end);
  assert.doesNotMatch(block, /Authorization/);
  assert.match(block, /fiiviu_provider_session/);
});

test("provider login keeps the session token cookie-only", () => {
  const source = read("worker-entry.js");
  assert.match(source, /Set-Cookie.*providerSessionCookie/s);
  const loginStart = source.indexOf("async function handleProviderLogin");
  const loginEnd = source.indexOf("async function handleProviderSession", loginStart);
  const loginBlock = source.slice(loginStart, loginEnd);
  assert.doesNotMatch(loginBlock, /sessionToken\s*:/);
});

test("admin CORS is restricted in worker-entry too", () => {
  const source = read("worker-entry.js");
  const adminStart = source.indexOf('request.method === "OPTIONS"');
  const adminEnd = source.indexOf('if (request.method === "POST" && url.pathname === "/api/admin/resend-confirmation")', adminStart);
  const block = source.slice(adminStart, adminEnd);
  assert.match(block, /PUBLIC_APP_URL/);
  assert.ok(block.includes("https://fiiviu.ro"));
  assert.match(block, /Access-Control-Allow-Origin.*origin/s);
  assert.doesNotMatch(block, /Access-Control-Allow-Origin.*\*/s);
});


test("legacy worker payment-intent endpoint is disabled", () => {
  const source = read("worker.js");
  const entry = read("worker-entry.js");
  assert.match(source, /Legacy payment endpoint disabled/);
  assert.match(source, /return json\(\s*\{ error: \"Legacy payment endpoint disabled/);
  const legacyStart = source.indexOf('if (url.pathname === "/api/create-payment-intent")');
  const legacyBlock = source.slice(legacyStart, legacyStart + 300);
  assert.ok(legacyStart >= 0);
  assert.doesNotMatch(legacyBlock, /params\.set\(\"amount\",String\(amount\)\)/);
});

test("secure entry routes payment creation through marketplace worker", () => {
  const source = read("secure-entry.js");
  const marketplaceIndex = source.indexOf('import marketplaceWorker from "./marketplace-entry.js";');
  const fallbackIndex = source.indexOf('return applyApiSecurityHeaders(await marketplaceWorker.fetch(request, env, ctx), request, env);');
  assert.ok(marketplaceIndex >= 0 && fallbackIndex > marketplaceIndex);
});
test("provider auth schema is migration-owned, not runtime-created", () => {
  const source = read("provider-auth.js");
  const migration = read("migrations/007_provider_auth.sql");
  assert.doesNotMatch(source, /CREATE TABLE IF NOT EXISTS provider_(?:accounts|sessions)/);
  assert.match(source, /sqlite_master/);
  assert.match(source, /Provider authentication schema is missing/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS provider_accounts/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS provider_sessions/);
});
test("provider marketplace schemas are migration-owned", () => {
  const source = read("worker-entry.js");
  const migration = read("migrations/008_provider_marketplace_schema.sql");
  for (const table of ["providers","offers","provider_payouts"]) {
    assert.doesNotMatch(source, new RegExp("CREATE TABLE IF NOT EXISTS " + table));
    assert.match(migration, new RegExp("CREATE TABLE IF NOT EXISTS " + table));
  }
  assert.match(source, /Providers schema is missing/);
  assert.match(source, /Booking settlement schema is incomplete/);
});


test("organizer admin key is memory-only", () => {
  const source = read("organizer-admin.html");
  assert.match(source, /let adminKey = ""/);
  assert.doesNotMatch(source, /sessionStorage\.getItem\("fiiviu_admin_key"\)/);
  assert.doesNotMatch(source, /sessionStorage\.setItem\("fiiviu_admin_key"/);
  assert.doesNotMatch(source, /sessionStorage\.removeItem\("fiiviu_admin_key"/);
});

test("organizer admin accepts raw and Bearer-prefixed admin keys", () => {
  const source = read("organizer-admin.html");
  assert.match(source, /function normalizeAdminKey\(value\)/);
  assert.match(source, /replace\(\/\^Bearer\\s\+\/i/);
  assert.match(source, /Authorization.*Bearer.*normalizeAdminKey\(adminKey\)/);
  assert.match(source, /const key=normalizeAdminKey\(document\.getElementById\("adminKey"\)\.value\)/);
});

test("admin offer deletion is safe around existing bookings", () => {
  const source = read("worker.js");
  assert.match(source, /request\.method==="DELETE"/);
  assert.match(source, /SELECT id,title,provider_ref,active FROM offers/);
  assert.match(source, /FROM bookings WHERE experience_name=\? AND provider_name=\?/);
  assert.match(source, /UPDATE offers SET active=0,updated_at=CURRENT_TIMESTAMP/);
  assert.match(source, /DELETE FROM offers WHERE id=\?/);
});


test("admin response CORS is first-party restricted, not wildcard", () => {
  const source = read("worker.js");
  assert.match(source, /const isAdminPath = url\.pathname\.startsWith\("\/api\/admin\/"\)/);
  assert.match(source, /allowedAdminOrigins/);
  assert.match(source, /if \(isAdminPath\)/);
  assert.doesNotMatch(source, /isAdminPath[\\s\\S]{0,800}Access-Control-Allow-Origin.*\\*.*isAdminPath/);
});

test("secure admin CORS permits the organizer DELETE action", () => {
  const source = read("secure-entry.js");
  assert.match(source, /Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS"/);
});

test("provider API requires an authenticated cookie session", () => {
  const source = read("worker-entry.js");
  assert.match(source, /authenticateProviderSession\(request,env\)/);
  assert.match(source, /providerRefFromSession\(request,env\)/);
  assert.match(source, /const providerRef=await providerRefFromSession\(request,env\)/);
  assert.match(source, /const provider=await env\.DB\.prepare\("SELECT provider_ref,name,contact_email,connect_account_id,active FROM providers WHERE provider_ref=\? LIMIT 1"\)/);
  assert.doesNotMatch(source, /PROVIDER_ACCOUNT_MAP_JSON/);
  assert.doesNotMatch(source, /PROVIDER_ADMIN_KEY/);
  assert.doesNotMatch(source, /STRIPE_PROVIDER_CONNECT_ACCOUNT_ID/);
});


test("legacy marketplace provider auth fallbacks are disabled", () => {
  const source = read("marketplace-entry.js");
  assert.doesNotMatch(source, /PROVIDER_ACCOUNT_MAP_JSON/);
  assert.doesNotMatch(source, /PROVIDER_ADMIN_KEY/);
  assert.doesNotMatch(source, /STRIPE_PROVIDER_CONNECT_ACCOUNT_ID/);
  assert.doesNotMatch(source, /Authorization.*Bearer/s);
  assert.match(source, /authenticateProviderSession\(request,env\)/);
});

test("marketplace catalog publishes only saved provider experiences; checkout still requires verification", () => {
  const source = read("marketplace-entry.js");
  assert.match(source, /FROM providers WHERE provider_ref=\? AND active=1 LIMIT 1/);
  const publicCatalog = source.slice(source.indexOf("async function handlePublicOffers"), source.indexOf("async function createMarketplacePaymentIntent"));
  assert.match(publicCatalog, /INNER JOIN providers p/);
  assert.match(publicCatalog, /FROM experiences e/);
  assert.match(publicCatalog, /e\.status='published'/);
  assert.doesNotMatch(publicCatalog, /FROM offers o/);
  assert.match(publicCatalog, /CASE WHEN p\.verification_status='verified' AND p\.trader_self_certified=1/);
  assert.match(source, /const requiredProviderFields = \["company_name","cui","contact_email"/);
  assert.match(source, /Number\(activeProvider\.trader_self_certified\)!==1/);
});


test("sandbox settlement rows with a test transfer are not reprocessed", () => {
  const source = read("stripe-webhook.js");
  assert.match(source, /settlement_status='pending'.*provider_transfer_id IS NULL.*settlement_test_transfer_id IS NULL/);
  assert.ok(source.includes("settlement_test_transfer_id IS NULL AND (settlement_last_attempt_at IS NULL OR settlement_last_attempt_at<=datetime('now','-15 minutes')) ORDER BY id ASC LIMIT 50"));
});


test("Stripe webhook schema checks are read-only and migration-owned", () => {
  const source = read("stripe-webhook.js");
  assert.match(source, /PRAGMA table_info\(/);
  assert.match(source, /Required D1 table is missing/);
  assert.match(source, /D1 table schema is incomplete/);
  assert.doesNotMatch(source, /\bCREATE\s+(?:TABLE|INDEX)\s+/i);
  assert.doesNotMatch(source, /\bALTER\s+TABLE\b/i);
});


test("static assets carry active baseline browser security headers", () => {
  const source = read("_headers");
  assert.match(source, /^\/\*\n/);
  assert.doesNotMatch(source, /\*\//);
  assert.match(source, /^  Strict-Transport-Security:\s*max-age=31536000; includeSubDomains$/m);
  assert.match(source, /^  X-Frame-Options:\s*DENY$/m);
  assert.match(source, /^  X-Content-Type-Options:\s*nosniff$/m);
  assert.match(source, /^  Referrer-Policy:\s*strict-origin-when-cross-origin$/m);
  assert.match(source, /^  Permissions-Policy:\s*camera=\(\), microphone=\(\), geolocation=\(\), payment=\(self\)$/m);
});


test("cancellation CORS is restricted to first-party origins", () => {
  const source = read("worker-entry.js");
  const start = source.indexOf("async function handleCancellation");
  const end = source.indexOf("async function", start + 20);
  const block = source.slice(start, end > start ? end : start + 5000);
  assert.match(block, /PUBLIC_APP_URL/);
  assert.ok(block.includes("https://fiiviu.ro"));
  assert.match(block, /Access-Control-Allow-Origin.*origin/);
  assert.doesNotMatch(block, /Access-Control-Allow-Origin": "\*"/);
  assert.match(block, /"Vary": "Origin"/);
});

test("cancellation API responses are marked non-cacheable", () => {
  const source = read("worker-entry.js");
  const start = source.indexOf("async function handleCancellation");
  const end = source.indexOf("async function", start + 20);
  const block = source.slice(start, end > start ? end : start + 5000);
  assert.match(block, /"Cache-Control": "no-store"/);
});

test("API responses receive baseline transport and browser security headers", () => {
  const source = read("secure-entry.js");
  assert.match(source, /Strict-Transport-Security.*max-age=31536000; includeSubDomains/);
  assert.match(source, /X-Content-Type-Options.*nosniff/);
  assert.match(source, /Referrer-Policy.*strict-origin-when-cross-origin/);
  assert.match(source, /Permissions-Policy.*payment=\(self\)/);
  assert.match(source, /applyApiSecurityHeaders\(await adminWorker\.fetch/);
  assert.match(source, /applyApiSecurityHeaders\(await marketplaceWorker\.fetch/);
  assert.match(source, /"Strict-Transport-Security": "max-age=31536000; includeSubDomains"/);
  assert.match(source, /"X-Content-Type-Options": "nosniff"/);
  assert.match(source, /"Referrer-Policy": "strict-origin-when-cross-origin"/);
  assert.match(source, /"Permissions-Policy": "camera=\(\), microphone=\(\), geolocation=\(\), payment=\(self\)"/);
});

test("admin settlement endpoints inherit a no-store cache policy", () => {
  const source = read("secure-entry.js");
  const corsStart = source.indexOf("function getAdminCors(request, env)");
  const corsEnd = source.indexOf("function applyApiSecurityHeaders", corsStart);
  const block = source.slice(corsStart, corsEnd);
  assert.match(block, /"Cache-Control": "no-store"/);
});

test("JSON API responses are marked non-cacheable", () => {
  for (const path of ["worker-entry.js", "marketplace-entry.js", "worker.js"]) {
    const source = read(path);
    assert.match(source, /Cache-Control[^\n]*no-store/);
  }
});


test("partner session cookie is host-only and malformed cookies fail closed", () => {
  const source = read("worker.js");
  const authStart = source.indexOf("async function authenticatePartner");
  const authEnd = source.indexOf("function partnerSessionCookie", authStart);
  const authBlock = source.slice(authStart, authEnd);
  assert.match(authBlock, /try \{[\s\S]*decodeURIComponent\(match\[1\]\)/);
  assert.match(authBlock, /catch \(_\) \{[\s\S]*return null/);
  assert.match(source, /__Host-fiiviu_partner_session=/);
  assert.doesNotMatch(source, /(?:^|["\'=;\s])fiiviu_partner_session=/);
  assert.match(source, /Path=\/; Max-Age=/);
  assert.match(source, /HttpOnly; Secure; SameSite=Lax/);
});

test("partner sessions are cookie-only", () => {
  const source = read("worker.js");
  const partnerHtml = read("partner.html");
  const authStart = source.indexOf("async function authenticatePartner");
  const authEnd = source.indexOf("function partnerSessionCookie", authStart);
  const authBlock = source.slice(authStart, authEnd);
  assert.doesNotMatch(authBlock, /Authorization/);
  assert.match(authBlock, /fiiviu_partner_session/);
  assert.match(source, /JSON\.stringify\(\{success:true,partnerRef:String\(account\.partner_ref\)\}\)/);
  assert.doesNotMatch(source, /JSON\.stringify\(\{success:true,partnerRef:String\(account\.partner_ref\),sessionToken:/);
  assert.doesNotMatch(partnerHtml, /localStorage\.setItem\(tokenKey/);
  assert.doesNotMatch(partnerHtml, /Authorization:'Bearer '\+token/);
});


test("booking access links are generated in the booking finalization path", () => {
  const worker = read("worker-entry.js");
  const secure = read("secure-entry.js");
  assert.match(worker, /booking_access_token/);
  assert.match(worker, /booking_url:/);
  assert.match(worker, /booking\.html\?id=/);
  assert.doesNotMatch(secure, /globalThis\.fetch\s*=\s*async function/);
  assert.doesNotMatch(secure, /__fiiviuSecureEmailPatch/);
});


test("admin origin normalization uses a valid end-anchored regex", () => {
  const source = read("worker.js");
  assert.ok(source.includes("replace(/\\/$/"));
});

test("secure entry does not persist request-scoped bindings on globalThis", () => {
  const source = read("secure-entry.js");
  assert.doesNotMatch(source, /globalThis\\.__fiiviuDB/);
  assert.doesNotMatch(source, /globalThis\\.__fiiviuPublicAppUrl/);
});


test("provider API responses do not expose wildcard CORS", () => {
  const source = read("secure-entry.js");
  assert.match(source, /restrictCors/);
  assert.match(source, /headers\.delete\("Access-Control-Allow-Origin"\)/);
  assert.match(source, /applyApiSecurityHeaders\(await adminWorker\.fetch\(request, env, ctx\), request, env, true\)/);
  assert.match(source, /Cache-Control.*no-store/);
});


test("public marketplace and partner responses do not default to wildcard CORS", () => {
  const marketplace = read("marketplace-entry.js");
  const worker = read("worker.js");
  assert.doesNotMatch(marketplace, /Access-Control-Allow-Origin": "\*"/);
  assert.doesNotMatch(worker, /corsHeaders\["Access-Control-Allow-Origin"\]\s*=\s*"\*"/);
});

test("marketplace checkout derives the payable amount from the server catalog", () => {
  const source = read("marketplace-entry.js");
  assert.match(source, /const unitPrice=Number\(experience\.price_cents\)/);
  assert.match(source, /const totalAmount=unitPrice\*guests/);
  assert.match(source, /body\.amount=fiiviuFeeAmount/);
  assert.doesNotMatch(source, /body\.amount=Number\(body\.amount/);
});

test("marketplace checkout replaces client booking IDs with a server-generated ID", () => {
  const source = read("marketplace-entry.js");
  assert.match(source, /body\.bookingId = "FV-" \+ crypto\.randomUUID\(\)/);
  assert.match(source, /body\.bookingId = "FV-" \+ crypto\.randomUUID\(\)\.replace\(\/-\/g, ""\)/);
});

test("marketplace checkout requires a published experience and active provider", () => {
  const source = read("marketplace-entry.js");
  assert.match(source, /String\(experience\.status\)!=="published"/);
  assert.match(source, /FROM providers WHERE provider_ref=\? AND active=1 LIMIT 1/);
  assert.match(source, /Experience provider is not currently active/);
});


test("local Wrangler secret files are excluded from Cloudflare Static Assets", () => {
  const ignore = read(".assetsignore");
  assert.match(ignore, /^\.dev\.vars$/m);
  assert.ok(ignore.includes(".dev.vars.*"));
  assert.ok(ignore.includes("*.env"));
  assert.ok(ignore.includes("*.env.*"));
});

test("public static pages never expose server secret names", () => {
  const pages = [
    read("index.html"),
    read("provider.html"),
    read("organizer-admin.html"),
    read("partner.html")
  ].join("\n");
  for (const secretName of [
    "STRIPE_SECRET_KEY",
    "STRIPE_WEBHOOK_SECRET",
    "EMAILJS_PRIVATE_KEY",
    "RESEND_API_KEY",
    "ADMIN_PAYOUT_KEY",
    "CLOUDFLARE_API_TOKEN",
    "CLOUDFLARE_ACCOUNT_ID"
  ]) {
    assert.doesNotMatch(
      pages,
      new RegExp(secretName.replaceAll("_", "[_]"))
    );
  }
});


test("marketplace image URLs are restricted to safe HTTP(S) sources", () => {
  const source = read("index.html");
  assert.match(source, /function safeImageUrl\(value, fallback = ""\)/);
  assert.match(source, /url\.protocol === "https:"/);
  assert.match(source, /url\.origin === window\.location\.origin && url\.protocol === "http:"/);
  assert.match(source, /imageUrl = safeImageUrl\(offer\.image_url\)/);
  assert.match(source, /safeImageUrl\(image\)/);
});


test("organizer access can be provisioned and emailed from admin", () => {
  const source = read("worker-entry.js");
  const auth = read("provider-auth.js");
  const admin = read("organizer-admin.html");
  assert.match(source, /async function handleAdminProviderPassword/);
  assert.match(source, /INSERT INTO provider_accounts/);
  assert.match(source, /DELETE FROM provider_sessions WHERE provider_ref=\?/);
  assert.match(auth, /fiiviu_provider_session/);
  assert.ok(source.includes("https://fiiviu.ro/provider.html"));
  assert.match(source, /emailSent:true/);
  assert.match(source, /temporaryPassword:password/);
  assert.match(admin, /createProviderLoginById/);
  assert.match(admin, /Zugang per E-Mail/);
  assert.match(admin, /\/api\/admin\/provider-password/);
});


test("provider session cookie is host-only and malformed cookies fail closed", () => {
  const source = read("provider-auth.js");
  assert.match(source, /__Host-fiiviu_provider_session=/);
  assert.ok(source.includes("Path=/; Max-Age="));
  assert.match(source, /HttpOnly; Secure; SameSite=Lax/);
  assert.ok(source.includes('try{return decodeURIComponent(match[1]);}catch{return "";}' ));
  assert.doesNotMatch(source, /(^|[^-])fiiviu_provider_session=/);
});


test("admin auth tolerates accidental whitespace around the configured secret", () => {
  const source = read("worker-entry.js");
  assert.ok(source.includes('String(request.headers.get("Authorization") || "").trim()'));
  assert.ok(source.includes('const provided = String(request.headers.get("Authorization") || "").trim();'));
  assert.ok(source.includes('String(env.ADMIN_PAYOUT_KEY || "").trim()'));
});


test("settlement status admin auth trims configured and incoming credentials", () => {
  const source = read("secure-entry.js");
  const start = source.indexOf('url.pathname === "/api/admin/settlement-status"');
  const end = source.indexOf('if (url.pathname.startsWith("/api/admin/")', start);
  const block = source.slice(start, end);
  assert.match(block, /String\(request\.headers\.get\("Authorization"\) \|\| ""\)\.trim\(\)/);
  assert.match(block, /String\(env\.ADMIN_PAYOUT_KEY \|\| ""\)\.trim\(\)/);
  assert.doesNotMatch(block, /request\.headers\.get\("Authorization"\) !== "Bearer " \+ String\(env\.ADMIN_PAYOUT_KEY\)/);
});

test("all legacy admin auth comparisons trim configured and incoming credentials", () => {
  const worker = read("worker.js");
  const secure = read("secure-entry.js");
  assert.match(worker, /function normalizeAdminCredential\(value\)/);
  assert.match(worker, /function isAdmin\(request,env\)\{const expected=normalizeAdminCredential\(env\.ADMIN_PAYOUT_KEY\);const provided=normalizeAdminCredential\(request\.headers\.get\("Authorization"\)\);return expected!==""&&provided===expected\}/);
  assert.doesNotMatch(worker, /request\.headers\.get\("Authorization"\)==="Bearer "\+env\.ADMIN_PAYOUT_KEY/);
  assert.doesNotMatch(secure, /request\.headers\.get\("Authorization"\) !== "Bearer " \+ String\(env\.ADMIN_PAYOUT_KEY\)/);
  assert.match(secure, /String\(request\.headers\.get\("Authorization"\) \|\| ""\)\.trim\(\)/);
  assert.match(secure, /String\(env\.ADMIN_PAYOUT_KEY \|\| ""\)\.trim\(\)/);
});

test("marketplace checkout revalidates that the experience provider is active", () => {
  const source = read("marketplace-entry.js");
  assert.match(source, /SELECT provider_ref,name,connect_account_id,active,verification_status,trader_self_certified,company_name,cui,contact_email,registered_address/);
  assert.match(source, /Experience provider is not currently active/);
  assert.match(source, /body\.providerName=String\(bodyProviderName\|\|experience\.provider_name\|\|""\)/);
});

test("marketplace checkout validates and propagates active partner attribution", () => {
  const source = read("marketplace-entry.js");
  assert.match(source, /const submittedPartnerRef=String\(body\.partnerRef\|\|""\)\.trim\(\)\.toUpperCase\(\)/);
  assert.match(source, /SELECT partner_ref FROM partners WHERE partner_ref=\? AND active=1 LIMIT 1/);
  assert.match(source, /if\(!partner\)return json\(\{error:"Unknown partner referral"\},400\)/);
  assert.match(source, /body\.partnerRef=partnerRef/);

  const worker = read("worker-entry.js");
  assert.match(worker, /params\.set\("metadata\[partner_ref\]",String\(data\.partnerRef\|\|"\"\)/);
});


test("internal provider and organizer surfaces are marked noindex", () => {
  const source = read("secure-entry.js");
  assert.match(source, /requestPath === "\/provider\.html"/);
  assert.match(source, /requestPath === "\/organizer-admin\.html"/);
  assert.match(source, /X-Robots-Tag/);
  assert.match(source, /noindex, nofollow, noarchive/);
  assert.match(source, /requestPath === "\/partner\.html"/);
  assert.match(source, /requestPath === "\/booking\.html"/);
});

test("retired partner token helpers and schema are no longer reachable", () => {
  const source = read("worker.js");
  assert.doesNotMatch(source, /generatePartnerToken/);
  assert.doesNotMatch(source, /hashPartnerToken/);
  assert.doesNotMatch(source, /ensurePartnerAuthTable/);
  assert.doesNotMatch(source, /partner_auth_tokens/);
  assert.match(source, /Legacy partner token endpoint disabled/);
});



test("provider test booking endpoint is routed through the authenticated worker", () => {
  const source = read("secure-entry.js");
  assert.match(source, /url\.pathname === "\/api\/provider-test-booking"/);
  assert.match(source, /url\.pathname === "\/api\/provider-test-booking"/);
  assert.match(source, /url\.pathname\.startsWith\("\/api\/provider\/"\)/);
});


test("personal booking view is backed by a token-bound read endpoint", () => {
  const source = read("worker-entry.js");
  const page = read("booking.html");
  assert.match(source, /url\.pathname === "\/api\/booking"/);
  assert.match(source, /WHERE\s+(?:b\.)?booking_id=\?\s+AND\s+(?:b\.)?booking_access_token=\?/);
  assert.match(source, /Invalid booking access/);
  assert.match(source, /Booking not found/);
  assert.match(page, /fetch\('\/api\/booking\?id=/);
  assert.match(page, /token/);
});


test("booking confirmations use branded Resend first and keep EmailJS only as fallback", () => {
  const source = read("worker-entry.js");
  const start = source.indexOf("async function sendConfirmationWithRetry");
  const end = source.indexOf("async function sendResendConfirmation", start);
  const block = source.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(block, /sendResendConfirmation\(env, booking\)/);
  assert.match(block, /sendEmailJsConfirmation\(env, booking\)/);
  assert.match(block, /Resend is the single primary provider/);
  assert.match(source, /function renderFiiViuBookingEmail/);
  assert.match(source, /border-bottom:4px solid #d6a64f/);
});

test("all three paid-booking notification emails include branded HTML and retain plain-text alternatives", () => {
  const source = read("worker-entry.js");
  const adminStart = source.indexOf("// Notify FiiViu independently");
  const adminEnd = source.indexOf("// Notify the organizer independently", adminStart);
  const admin = source.slice(adminStart, adminEnd);
  assert.match(admin, /renderFiiViuBookingEmail/);
  assert.match(admin, /html, text/);
  const providerStart = source.indexOf("async function sendProviderBookingNotification");
  const providerEnd = source.indexOf("async function sendCancellationNotifications", providerStart);
  const provider = source.slice(providerStart, providerEnd);
  assert.match(provider, /renderFiiViuBookingEmail/);
  assert.match(provider, /html,text/);
  const customerStart = source.indexOf("async function sendResendConfirmation");
  const customerEnd = source.indexOf("async function sendEmailJsConfirmation", customerStart);
  const customer = source.slice(customerStart, customerEnd);
  assert.match(customer, /renderFiiViuBookingEmail/);
  assert.match(customer, /customer-booking/);
  assert.match(customer, /\.join\("\\n"\)/);
  assert.match(source, /escapeFiiViuEmail/);
});

test("provider test booking is session-protected before any booking write", () => {
  const source = read("worker-entry.js");
  const start = source.indexOf("async function handleProviderTestBooking");
  const end = source.indexOf("async function handleProviderLogout", start);
  const block = source.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(block, /providerRefFromSession\(request, env\)/);
  const auth = block.indexOf('if (!providerRef) return json({ error: "Unauthorized provider credentials" }, 401);');
  const insert = block.indexOf("INSERT INTO bookings");
  assert.ok(auth >= 0 && insert > auth);
});

test("admin provider password provisioning requires the admin bearer key", () => {
  const source = read("worker-entry.js");
  const start = source.indexOf("async function handleAdminProviderPassword");
  const end = source.indexOf("async function handleAdminProviderPayout", start);
  const block = source.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(block, /isAdminRequest\(request,env\)/);
  assert.match(block, /request.method!==\"POST\"/);
});


test("production deploy preserves existing secret bindings without reading or changing secret values", () => {
  const deploy = read(".github/workflows/deploy-production.yml");
  assert.ok(deploy.includes('keep_bindings: ["plain_text", "secret_text"]'));
  assert.ok(!deploy.includes("STRIPE_WEBHOOK_SECRET:"));
  assert.ok(!deploy.includes("ADMIN_PAYOUT_KEY:"));
  assert.ok(!deploy.includes('type: "secret_text", name:'));
  assert.ok(!deploy.includes("/workers/scripts/getlocalis/secrets"));
});

test("production smoke runs after a successful production deploy", () => {
  const workflow = read(".github/workflows/launch-production-smoke.yml");
  assert.match(workflow, /workflow_run:/);
  assert.match(workflow, /workflows: \["Deploy production Worker"\]/);
  assert.match(workflow, /types: \[completed\]/);
  assert.match(workflow, /github\.event\.workflow_run\.conclusion == 'success'/);
  const deploy = read(".github/workflows/deploy-production.yml");
  assert.doesNotMatch(deploy, /Wait for public Pages deployment/);
  assert.doesNotMatch(deploy, /sha256sum index\\.html/);
  assert.match(deploy, /Upload and deploy Worker with updated static assets/);
  assert.match(deploy, /Verify production endpoint/);
});

test("production smoke workflow guards wildcard CORS and protected boundaries", () => {
  const workflow = read(".github/workflows/launch-production-smoke.yml");
  assert.match(workflow, /permissions:\s*\{\}/);
  assert.ok(workflow.includes("if grep -Eqi '^access-control-allow-origin:[[:space:]]*\\*[[:space:]]*$'"));
  assert.doesNotMatch(workflow, /access-control-allow-origin: \*/);
  assert.ok(workflow.includes("permissions-policy: camera=(), microphone=(), geolocation=(), payment=(self)"));
  for (const marker of [
    "https://fiiviu.ro/api/provider-test-booking",
    "for path in connect-status connect-onboarding",
    "https://fiiviu.ro/api/admin/provider-password",
    "https://fiiviu.ro/api/stripe/webhook"
  ]) assert.ok(workflow.includes(marker), marker + " smoke check missing");
});

test("partner commission enforces the configured hold period", () => {
  const source = read("worker.js");
  const start = source.indexOf("async function getPartnerStats");
  const end = source.indexOf("async function searchPartnerPayments", start);
  const block = source.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(block, /const holdDays=getPartnerHoldDays\(env\)/);
  assert.match(block, /const cutoff=Math\.floor\(Date\.now\(\)\/1000\)-\(holdDays\*86400\)/);
  assert.match(block, /eventTimestamp<=cutoff/);
  assert.match(block, /eventTimestamp\+holdDays\*86400/);
  assert.doesNotMatch(block, /Math\.floor\(Date\.now\(\)\/1000\)>=eventTimestamp/);
});

test("production deploy is non-destructive and deploys without production D1 writes", () => {
  const workflow = read(".github/workflows/deploy-production.yml");
  for (const forbidden of ["Repair production D1 schema", "ALTER TABLE", "CREATE TABLE", "CREATE INDEX", "UPDATE experiences", "UPDATE offers", "INSERT INTO", "DELETE FROM"]) {
    assert.ok(!workflow.includes(forbidden), "unexpected production mutation: " + forbidden);
  }
  assert.ok(workflow.includes("Verify production D1 schema (read-only)"));
  assert.ok(workflow.includes("SELECT capacity,duration,availability_rules"));
  assert.ok(workflow.includes("SELECT offer_id,proof_token,total_amount_cents"));
  assert.ok(workflow.includes("Upload and deploy Worker with updated static assets"));
  assert.ok(workflow.includes("--request PUT"));
  assert.ok(workflow.includes('workers/scripts/getlocalis"'));
  assert.ok(workflow.includes('keep_bindings: ["plain_text", "secret_text"]'));
  assert.ok(workflow.includes("Verify production endpoint"));
  assert.ok(workflow.includes(".result.items[0].id"), "rollback version lookup must support Cloudflare API result.items");
});

test("iOS app icon references an existing static asset", () => {
  const html = read("index.html");
  const icon = html.match(/apple-touch-icon[^>]+href="([^"]+)"/)?.[1] || "";
  assert.ok(icon, "apple-touch-icon reference missing");
  const path = icon.split("?")[0].replace(/^\//, "");
  assert.ok(path === "icons/icon-192.svg", "apple-touch-icon must point to the checked-in PNG/SVG asset");
  assert.match(read(path), /<svg[\s>]/i);
});


test("signed refund webhooks revoke paid booking deposit proofs", () => {
  const webhook = read("stripe-webhook.js");
  assert.match(webhook, /async function recordRefundEvent/);
  assert.match(webhook, /refundSucceeded/);
  assert.match(webhook, /UPDATE bookings SET payment_status='refunded'/);
  const worker = read("worker-entry.js");
  assert.match(worker, /!== "paid"/);
});

test("public deposit proof verification is routed to the booking worker", () => {
  const secure = read("secure-entry.js");
  assert.match(secure, /url\.pathname === "\/api\/booking-proof"/);
  const worker = read("worker-entry.js");
  assert.match(worker, /async function handleBookingProof/);
  assert.match(worker, /!== "paid"/);
});

test("production asset upload preserves Worker-first security routing", () => {
  const workflow = read(".github/workflows/deploy-production.yml");
  assert.match(workflow, /run_worker_first:\s*true/);
  assert.match(workflow, /not_found_handling:\s*"single-page-application"/);
});

test("public static assets are served through the Worker for header enforcement", () => {
  const config = read("wrangler.jsonc");
  assert.match(config, /"pattern":\s*"fiiviu\.ro\/\*"/);
  assert.match(config, /"zone_name":\s*"fiiviu\.ro"/);
  assert.match(config, /"run_worker_first":\s*true/);
  const worker = read("worker.js");
  assert.match(worker, /return env\.ASSETS\.fetch\(request\)/);
});

test("production deploy does not depend on GitHub Pages readiness", () => {
  const workflow = read(".github/workflows/deploy-production.yml");
  assert.doesNotMatch(workflow, /Wait for public Pages deployment/);
  assert.doesNotMatch(workflow, /pages build and deployment/);
  assert.match(workflow, /Upload and deploy Worker with updated static assets/);
  assert.match(workflow, /Verify production endpoint/);
});

test("production deploy avoids route-write permission dependency and retains secret bindings", () => {
  const workflow = read(".github/workflows/deploy-production.yml");
  assert.ok(workflow.includes('workers/scripts/getlocalis"'));
  assert.ok(workflow.includes("--request PUT"));
  assert.ok(workflow.includes("ASSET_COMPLETION_JWT"));
  assert.ok(!workflow.includes("keep_assets: true"));
  assert.ok(workflow.includes('keep_bindings: ["plain_text", "secret_text"]'));
  assert.ok(!workflow.includes("ADMIN_PAYOUT_KEY:"));
  assert.ok(workflow.includes("wrangler@4 versions deploy"));
  assert.ok(!workflow.includes("WORKER_VERSION_ID"));
  assert.ok(!workflow.includes("cloudflare/wrangler-action@v4"));
  assert.ok(!workflow.includes("command: deploy"));
});

test("provider account cancellation and deep provider routes reach the active Worker", () => {
  const secure = read("secure-entry.js");
  for (const route of [
    "/api/provider-account-cancel",
    "/anbieter/dashboard/buchungen",
    "/anbieter/dashboard/buchungen/",
    "/anbieter/angebote/neu",
    "/anbieter/angebote/neu/"
  ]) assert.ok(secure.includes(route), route + " must be routed before the maintenance gate");
  const cancelRoute = secure.indexOf('url.pathname === "/api/provider-account-cancel"');
  assert.ok(cancelRoute >= 0);
  assert.ok(secure.indexOf("adminWorker.fetch(request, env, ctx)", cancelRoute) > cancelRoute);
});

test("Stripe Connect endpoints authenticate provider sessions before checking Stripe configuration", () => {
  const worker = read("worker-entry.js");
  for (const name of ["handleProviderConnectOnboarding", "handleProviderConnectStatus"]) {
    const start = worker.indexOf("async function " + name);
    assert.notEqual(start, -1, name + " handler must exist");
    const end = worker.indexOf("\\nasync function ", start + 1);
    const block = worker.slice(start, end < 0 ? undefined : end);
    assert.ok(block.indexOf("providerRefFromSession") < block.indexOf("STRIPE_SECRET_KEY"), name + " must authenticate before revealing Stripe configuration");
  }
});

test("provider self-cancellation revokes access but preserves audit history", () => {
  const worker = read("worker-entry.js");
  assert.match(worker, /\/api\/provider-account-cancel/);
  assert.match(worker, /body\.confirm_cancellation !== true/);
  assert.match(worker, /UPDATE providers SET active=0/);
  assert.match(worker, /UPDATE provider_accounts SET active=0/);
  assert.match(worker, /DELETE FROM provider_sessions WHERE provider_ref=\?/);
  assert.match(worker, /Keep contract acceptance and booking\/settlement history/);
  assert.doesNotMatch(worker, /DELETE FROM vendor_contract_logs/);
  assert.doesNotMatch(worker, /DELETE FROM bookings/);
});



test("production request entrypoints use the active worker modules, not legacy worker.js", () => {
  assert.match(read("secure-entry.js"), /worker-entry\.js/);
  assert.match(read("marketplace-entry.js"), /worker-entry\.js/);
});

test("shared redesign styles and local font are linked across customer and operations pages", () => {
  const pages = [
    "index.html", "anbieter-register.html", "booking.html", "booking-verification.html",
    "cancel.html", "provider.html", "partner.html", "partner-werden.html", "partner-bulk.html",
    "organizer-admin.html", "admin.html", "admin/index.html",
    "legal/anbieter-bedingungen.html", "legal/anulare-si-rambursare.html",
    "legal/impressum.html", "legal/index.html", "legal/politica-cookie.html",
    "legal/politica-de-confidentialitate.html", "legal/termeni-si-conditii.html"
  ];
  for (const page of pages) {
    const source = read(page);
    assert.match(source, /href=["']\/assets\/css\/fiiviu-design-system\.css["']/i, page);
  }
  const design = read("assets/css/fiiviu-design-system.css");
  assert.match(design, /font-display:\s*swap/i);
  assert.match(design, /\/assets\/fonts\/Manrope-Variable\.ttf/);
  assert.match(design, /--fii-color-orange-dark:\s*#a94717/i);
  assert.match(design, /--fii-color-orange-ink:\s*#241a16/i);
  assert.match(design, /prefers-reduced-motion/);
  assert.match(read("CREDITS.md"), /SIL Open Font License 1\.1/);
});

test("homepage redesign preserves translated copy and existing category actions", () => {
  const source = read("index.html");
  for (const lang of ["de", "en", "ro"]) {
    const start = source.indexOf("    " + lang + ": {");
    const end = source.indexOf("\n    },", start);
    assert.ok(start >= 0 && end > start, "translation block exists: " + lang);
    const block = source.slice(start, end);
    for (const key of ["hero_location_label", "hero_discovery_label", "category_open_label"]) {
      assert.match(block, new RegExp(key + ":"));
    }
  }
  assert.match(source, /onclick=["']showCategory\('action-adventure'\)/);
  assert.match(source, /onclick=["']showCategory\('wellness-beauty'\)/);
  assert.match(source, /onclick=["']showCategory\('nightlife'\)/);
  assert.match(source, /data-category="wellness-beauty"/);
  assert.match(source, /data-category="action-adventure"/);
  assert.match(source, /BUCUREȘTI/);
  assert.match(source, /id="category-view"/, "the category route container must remain present");
  assert.match(source, /id="category-items-grid"/, "the category result grid must remain present");
  assert.ok(source.includes("ș") && source.includes("ț"), "Romanian comma-below diacritics are present");
});


test("admin control center health checks are read-only and independent", () => {
  const source = read("worker-entry.js");
  const start = source.indexOf("async function handleAdminControlCenter");
  const end = source.indexOf("async function handleAdminResendConfirmation", start);
  const handler = source.slice(start, end);
  assert.ok(start >= 0 && end > start, "admin control center handler exists");
  assert.ok(!handler.includes("DELETE FROM booking_settlements"), "health check must not delete settlement rows");
  assert.ok(!handler.includes("const payout = settlements"), "health check must not read an undefined settlements variable");
  assert.ok(handler.includes("result.system.email = Boolean"));
  assert.ok(handler.includes('stripeGet(env, "/v1/balance")'));
  assert.ok(
    handler.indexOf('stripeGet(env, "/v1/balance")') < handler.indexOf("await ensureBookingColumns"),
    "Stripe health check runs independently of D1 queries"
  );
  assert.ok(handler.includes("result.system.d1 = true"));
});


test("admin control center keeps daily revenue separated by original currency", () => {
  const worker = read("worker-entry.js");
  const admin = read("admin.html");
  const adminIndex = read("admin/index.html");
  const start = worker.indexOf("async function handleAdminControlCenter");
  const end = worker.indexOf("async function handleAdminResendConfirmation", start);
  const handler = worker.slice(start, end);
  assert.ok(handler.includes("amount_cents,currency,created_at"));
  assert.match(handler, /revenueByCurrency/);
  assert.match(handler, /String\(b\.currency \|\| "eur"\)\.trim\(\)\.toLowerCase\(\)/);
  assert.match(handler, /totals\[currency\] = \(totals\[currency\] \|\| 0\) \+ Number\(b\.amount_cents \|\| 0\)/);
  assert.match(handler, /revenueCents = Number\(result\.today\.revenueByCurrency\.eur \|\| 0\)/);
  assert.match(admin, /Object\.entries\(revenueByCurrency\)/);
  assert.match(admin, /currency:currency\.toUpperCase\(\)/);
  assert.match(admin, /revenueParts\.join\(' \+ '\)/);
  assert.match(adminIndex, /revenueParts\.join\(' \+ '\)/);
});


test("admin booking history uses read-only server-side pagination and filters", () => {
  const worker = read("worker-entry.js");
  const start = worker.indexOf("async function handleAdminBookings");
  const end = worker.indexOf("async function handleAdminControlCenter", start);
  const handler = worker.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(handler, /COUNT\(\*\) AS total/);
  assert.match(handler, /LIMIT \? OFFSET \?/);
  assert.match(handler, /pageSize = Math\.max\(10, Math\.min\(100/);
  assert.match(handler, /payment_status = \?/);
  assert.match(handler, /date\(created_at\) >= date\(\?\)/);
  assert.doesNotMatch(handler, /INSERT INTO|UPDATE bookings|DELETE FROM|ensureBookingColumns/);
  const admin = read("admin.html");
  const adminIndex = read("admin/index.html");
  assert.match(admin, /bookingPrevious/);
  assert.match(adminIndex, /bookingPrevious/);
  assert.match(adminIndex, /bookingPaymentStatus/);
  assert.match(admin, /bookingNext/);
  assert.match(admin, /bookingFrom/);
  assert.match(admin, /bookingPaymentStatus/);
  assert.match(admin, /Buchungen insgesamt/);
});

test("admin provider directory formats cent totals as major currency units", () => {
  for (const path of ["admin.html", "admin/index.html"]) {
    const html = read(path);
    assert.match(html, /Number\(cents\|\|0\)\/100\)\.toLocaleString/);
  }
});

test("admin provider directory is authenticated, read-only, and includes provider, experience, booking, and contract details", () => {
  const source = read("worker-entry.js");
  const start = source.indexOf("async function handleAdminProviderDirectory");
  const end = source.indexOf("async function handleAdminBookings", start);
  assert.ok(start >= 0 && end > start);
  const handler = source.slice(start, end);
  assert.match(source, /url\.pathname === "\/api\/admin\/provider-directory"/);
  assert.match(handler, /isAdminRequest\(request, env\)/);
  assert.match(handler, /SELECT \* FROM providers/);
  assert.match(handler, /SELECT \* FROM offers WHERE provider_ref=\?/);
  assert.match(handler, /FROM bookings WHERE provider_ref=\?/);
  assert.match(handler, /FROM vendor_contract_logs WHERE provider_ref=\?/);
  const readOnlyDetail = handler.slice(handler.indexOf("if (providerRef)"), handler.indexOf("const [providerRows", handler.indexOf("if (providerRef)")));
  assert.ok(readOnlyDetail.length > 0);
  assert.doesNotMatch(readOnlyDetail, /\b(?:INSERT|UPDATE|DELETE|ALTER|CREATE)\s+(?:INTO\s+)?(?:TABLE\s+)?/i);
  assert.match(handler, /INSERT INTO provider_verification_events/);
  assert.match(handler, /INSERT INTO provider_verification_sources/);
  for (const path of ["admin.html", "admin/index.html"]) {
    const html = read(path);
    assert.match(html, /id="providerDirectorySection"/);
    assert.match(html, /api\/admin\/provider-directory/);
    assert.match(html, /Vollständiges Profil und Details öffnen/);
    assert.match(html, /Buchungshistorie/);
  }
});


test("admin test email uses authenticated Resend path without touching booking data", () => {
  const source = read("worker-entry.js");
  assert.match(source, /url\.pathname === "\/api\/admin\/test-email"/);
  assert.match(source, /async function handleAdminTestEmail\(request, env\)/);
  assert.match(source, /from: "FiiViu <noreply@fiiviu\.ro>"/);
  assert.match(source, /to: \[recipient\]/);
  const handler = source.slice(source.indexOf("async function handleAdminTestEmail"), source.indexOf("async function handleAdminProviderDirectory"));
  assert.match(handler, /isAdminRequest\(request, env\)/);
  assert.doesNotMatch(handler, /\b(?:INSERT|UPDATE|DELETE|ALTER|CREATE)\b/i);
  assert.doesNotMatch(handler, /STRIPE_SECRET_KEY|payment_intent|booking_id/i);
});


test("paid booking notifications validate internal recipient and retry Resend delivery", () => {
  const worker = read("worker-entry.js");
  const adminStart = worker.indexOf("// Notify FiiViu independently");
  const adminEnd = worker.indexOf("// Notify the organizer independently", adminStart);
  const admin = worker.slice(adminStart, adminEnd);
  assert.ok(adminStart >= 0 && adminEnd > adminStart);
  assert.ok(admin.includes("if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(recipient))"), "internal recipient validation must use a valid email regex");
  assert.match(worker, /async function sendResendEmailWithRetry/);
  assert.match(worker, /attempt < 3/);
  assert.match(worker, /notificationType/);
  const providerStart = worker.indexOf("async function sendProviderBookingNotification");
  const providerEnd = worker.indexOf("async function sendCancellationNotifications", providerStart);
  const provider = worker.slice(providerStart, providerEnd);
  assert.match(provider, /sendResendEmailWithRetry\(env/);
  assert.match(provider, /provider_notification_email_error/);
  assert.match(provider, /provider_notification_email_sent_at=CURRENT_TIMESTAMP/);
});


test("admin booking history safely formats ISO and localized date values", () => {
  for (const path of ["admin.html", "admin/index.html"]) {
    const html = read(path);
    assert.ok(html.includes("function formatAdminBookingDate(value)"));
    assert.ok(html.includes("toLocaleDateString(document.documentElement.lang||navigator.language"));
    assert.ok(html.includes("const dateLabel=formatAdminBookingDate(b.booking_date)"));
    assert.ok(!html.includes("new Date(date+'T12:00:00')"));
  }
});


test("automatic provider payouts fail closed unless explicitly enabled", async () => {
  const result = await releaseDueProviderSettlements({
    ENABLE_PROVIDER_AUTO_PAYOUTS: "false",
    get DB() { throw new Error("database must not be accessed while payouts are disabled"); },
    get STRIPE_SECRET_KEY() { throw new Error("Stripe must not be accessed while payouts are disabled"); }
  });
  assert.deepEqual(result, {
    processed: 0,
    transferred: 0,
    tested: 0,
    disabled: true,
    reason: "Provider auto-payouts are disabled pending reconciliation and explicit enablement."
  });
});

test("automatic provider payout opt-in does not bypass missing infrastructure checks", async () => {
  const result = await releaseDueProviderSettlements({
    ENABLE_PROVIDER_AUTO_PAYOUTS: "true",
    STRIPE_SECRET_KEY: "sk_test_fixture"
  });
  assert.deepEqual(result, {
    processed: 0,
    transferred: 0,
    tested: 0,
    disabled: true,
    reason: "A valid Stripe secret key is required."
  });
});

test("production flyer smoke check targets the current PNG asset", () => {
  const workflow = read(".github/workflows/deploy-production.yml");
  assert.ok(workflow.includes("fiiviu-anbieter-flyer-neu.png"));
  assert.ok(workflow.includes("content-type: image/png"));
  assert.ok(!workflow.includes("fiiviu-anbieter-flyer.jpg"));
});


test("settlement claims use only schema-supported states and recover stale attempts", () => {
  const migration = read("migrations/003_settlement_ledger.sql");
  const source = read("stripe-webhook.js");
  assert.ok(migration.includes("'pending','ready','transferred','failed','refunded','cancelled'"));
  assert.ok(!source.includes("settlement_status='releasing'"));
  assert.ok(source.includes("settlement_last_attempt_at<=datetime('now','-15 minutes')"));
  assert.ok(source.includes("SET settlement_last_attempt_at=CURRENT_TIMESTAMP"));
  assert.ok(source.includes("WHERE id=? AND settlement_status='pending'"));
});


test("offer checkout reserves capacity atomically before creating a Stripe PaymentIntent", () => {
  const marketplace = read("marketplace-entry.js");
  const worker = read("worker-entry.js");
  const start = marketplace.indexOf("async function createMarketplacePaymentIntent");
  const end = marketplace.indexOf("function normalizeMarketplaceBookingTime", start);
  const checkout = marketplace.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(checkout, /reserveOfferCapacity\(env/);
  assert.match(checkout, /capacityHoldRequired=true/);
  assert.match(checkout, /body\.offerId=Number\.isInteger\(Number\(experience\.offer_id\)\)/);
  assert.match(marketplace, /INSERT INTO offer_capacity_reservations[\s\S]*?SELECT \?,\?,\?,\?,\?/);
  assert.match(marketplace, /datetime\('now','\+15 minutes'\)/);
  assert.match(marketplace, /status IN \('pending','manual_review','consumed'\)/);
  assert.match(marketplace, /function capacityForOfferDate\(experience,date\)/);
  assert.match(marketplace, /capacityOverrides\?\.\[date\]/);
  assert.match(checkout, /releaseOfferCapacityReservation\(env,capacityReservationBookingId\)/);
  assert.match(worker, /metadata\[capacity_hold_required\]/);
});

test("availability includes active capacity holds and paid finalization claims its slot before booking insert", () => {
  const marketplace = read("marketplace-entry.js");
  const availabilityStart = marketplace.indexOf("async function handleOfferAvailability");
  const availabilityEnd = marketplace.indexOf("function offerDateAllowed", availabilityStart);
  const availability = marketplace.slice(availabilityStart, availabilityEnd);
  assert.ok(availabilityStart >= 0 && availabilityEnd > availabilityStart);
  assert.match(availability, /countActiveOfferReservationGuests/);
  assert.match(availability, /const linkedOfferId=offerId>0\?offerId:/);
  assert.match(availability, /capacityOfferId=linkedOfferId/);
  assert.match(availability, /countPaidOfferGuests\(env,effectiveOfferId,date,normalized\)/);
  assert.match(availability, /countActiveOfferReservationGuests\(env,effectiveOfferId,date,normalized\)/);
  assert.match(marketplace, /status IN \('pending','manual_review','consumed'\)/);
  assert.match(marketplace, /NOT EXISTS \(SELECT 1 FROM offer_capacity_reservations r WHERE r.payment_intent_id=b.payment_intent_id AND r.status='consumed'\)/);

  const worker = read("worker-entry.js");
  const finalizerStart = worker.indexOf("export async function finalizePaidBooking");
  const finalizerEnd = worker.indexOf("async function sendProviderBookingNotification", finalizerStart);
  const finalizer = worker.slice(finalizerStart, finalizerEnd);
  const terminalStateGuard = finalizer.indexOf("existingStatus");
  const claim = finalizer.indexOf("INSERT INTO offer_capacity_reservations");
  const bookingInsert = finalizer.indexOf("INSERT INTO bookings");
  assert.ok(terminalStateGuard >= 0 && terminalStateGuard < claim, "cancelled/refunded bookings must not be reactivated by duplicate webhook events");
  assert.ok(claim >= 0 && bookingInsert > claim, "paid slot must be claimed before booking insert");
  assert.match(finalizer, /cancellation_processing/);
  assert.match(finalizer, /existingPaymentStatus==="refunded"/);
  assert.match(finalizer, /SELECT status FROM offer_capacity_reservations WHERE booking_id=\?/);
  assert.match(finalizer, /existingReservation\?\.status\|\|""\)\.toLowerCase\(\)==="released"/);
  assert.match(finalizer, /SELECT refund_id FROM stripe_refund_events WHERE payment_intent_id=\?/);
  assert.match(finalizer, /'manual_review'/);
  assert.match(finalizer, /status IN \('pending','manual_review'\)/);
  assert.match(finalizer, /status='consumed'/);
  assert.match(finalizer, /expires_at='9999-12-31 23:59:59'/);
  assert.match(finalizer, /expires_at>CURRENT_TIMESTAMP/);
  assert.match(finalizer, /sameOfferByName/);
  assert.match(finalizer, /offerTitles/);
  assert.match(finalizer, /b\.payment_status='paid' OR b\.status='confirmed'/);
  assert.match(finalizer, /status IN \('pending','manual_review','consumed'\)/);
  assert.match(finalizer, /NOT EXISTS \(SELECT 1 FROM offer_capacity_reservations r WHERE r.payment_intent_id=b.payment_intent_id AND r.status='consumed'\)/);
  assert.match(finalizer, /payment_status<>'refunded'/);
  assert.match(worker, /UPDATE offer_capacity_reservations SET status='released'[\s\S]*?WHERE booking_id=/);
  const webhook = read("stripe-webhook.js");
  assert.match(webhook, /UPDATE offer_capacity_reservations SET status='released'[\s\S]*?WHERE payment_intent_id=/);
  assert.match(webhook, /Re-apply after refund reconciliation/);
});

test("capacity reservation migration is applied before the production Worker deploy", () => {
  const migration = read("migrations/025_offer_capacity_reservations.sql");
  assert.match(migration, /booking_id TEXT PRIMARY KEY/);
  assert.match(migration, /CHECK \(guests > 0\)/);
  assert.match(migration, /'pending','consumed','released','manual_review'/);
  const apply = read(".github/workflows/apply-booking-email-migration.yml");
  assert.match(apply, /migrations\/025_offer_capacity_reservations\.sql/);
  const deploy = read(".github/workflows/deploy-production.yml");
  assert.match(deploy, /SELECT booking_id,payment_intent_id,offer_id,booking_date,booking_time,guests,status,expires_at FROM offer_capacity_reservations LIMIT 0/);
  assert.match(deploy, /github\.event_name == 'workflow_dispatch' \|\| github\.event\.workflow_run\.conclusion == 'success'/);
});

test("provider login rate limits use hashed IP and email keys with separate thresholds", async () => {
  const request = new Request("https://fiiviu.ro/api/provider-login", {
    method: "POST",
    headers: { "CF-Connecting-IP": "203.0.113.42" }
  });
  const keys = await providerLoginRateLimitKeys(request, "Vendor@example.com");
  assert.equal(keys.length, 2);
  assert.deepEqual(keys.map(item => item.maxAttempts), [25, 8]);
  assert.match(keys[0].key, /^ip:[a-f0-9]{64}$/);
  assert.match(keys[1].key, /^email:[a-f0-9]{64}$/);
  assert.ok(keys.every(item => !item.key.includes("203.0.113.42") && !item.key.includes("vendor@example.com")));
});

test("provider login checks lockout before account lookup and clears counters after success", () => {
  const auth = read("provider-auth.js");
  const worker = read("worker-entry.js");
  const start = worker.indexOf("async function handleProviderLogin(request,env){");
  const end = worker.indexOf("async function handleProviderSession", start);
  const login = worker.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(login.indexOf("checkProviderLoginRateLimit(env,rateLimitKeys)") < login.indexOf("SELECT a.provider_ref"));
  assert.match(login, /recordProviderLoginFailure\(env,rateLimitKeys\)/);
  assert.match(login, /clearProviderLoginRateLimit\(env,rateLimitKeys\)/);
  assert.match(login, /response\.headers\.set\("Retry-After"/);
  assert.match(login, /fiiviu-provider-login-dummy-salt-v1/);
  assert.match(login, /email\.length>254\|\|password\.length>4096/);
  assert.match(auth, /DELETE FROM provider_login_rate_limits WHERE updated_at<=datetime\(/);
  assert.match(auth, /datetime\('now','-15 minutes'\)/);
  assert.match(auth, /datetime\('now','\+15 minutes'\)/);
  assert.match(auth, /provider_login_rate_limits/);
});

test("provider login rate-limit migration is applied and verified before production deploy", () => {
  const migration = read("migrations/026_provider_login_rate_limits.sql");
  assert.match(migration, /rate_key TEXT PRIMARY KEY/);
  assert.match(migration, /max_attempts INTEGER NOT NULL/);
  const apply = read(".github/workflows/apply-booking-email-migration.yml");
  assert.match(apply, /migrations\/026_provider_login_rate_limits\.sql/);
  const deploy = read(".github/workflows/deploy-production.yml");
  assert.match(deploy, /SELECT rate_key,attempts,max_attempts,window_started_at,blocked_until FROM provider_login_rate_limits LIMIT 0/);
  assert.match(deploy, /SELECT refund_id,payment_intent_id,charge_id,amount,status,event_type FROM stripe_refund_events LIMIT 0/);
});

test("direct 20/80 webhook checkout is finalized only by the canonical webhook handler", () => {
  const worker = read("worker-entry.js");
  const stripe = read("stripe-webhook.js");
  const routeStart = worker.indexOf('if (url.pathname === "/api/stripe/webhook")');
  const routeEnd = worker.indexOf('if (request.method === "POST" && url.pathname === "/api/create-payment-intent")', routeStart);
  assert.ok(routeStart >= 0 && routeEnd > routeStart);
  const route = worker.slice(routeStart, routeEnd);
  const directBranchStart = stripe.indexOf("} else if (directProviderPayment) {");
  const directBranchEnd = stripe.indexOf("} else {", directBranchStart + 1);
  assert.ok(directBranchStart >= 0 && directBranchEnd > directBranchStart);
  assert.match(stripe.slice(directBranchStart, directBranchEnd), /await finalizePaidBooking\(env, paymentIntent\)/);
  assert.match(route, /else if \(!directPaymentModel\) \{[\s\S]*?ctx\.waitUntil\(finalizePaidBooking\(env, paymentIntent\)\)/);
  assert.doesNotMatch(route, /else \{\s*ctx\.waitUntil\(finalizePaidBooking\(env, paymentIntent\)\)/);
});


test("admin partner action handlers safely serialize provider-controlled strings", () => {
  const admin = read("admin.html");
  assert.ok(admin.includes("function inlineArg(value){return escapeHtml(JSON.stringify(String(value??'')));}"));
  assert.ok(admin.includes("openEdit(${p.id},${inlineArg(p.name)},${inlineArg(p.type)}"));
  assert.ok(admin.includes("printQr(${inlineArg(qr)},${inlineArg(p.name)},${inlineArg(p.partner_ref)})"));
  assert.ok(admin.includes("generatePartnerLogin(${inlineArg(p.partner_ref)},${inlineArg(p.contact_email||'')})"));
  assert.ok(!admin.includes("escapeJs("));
});


test("admin UI uses a rate-limited HttpOnly session on the actual /admin route", () => {
  const admin = read("admin.html");
  const worker = read("worker-entry.js");
  const secure = read("secure-entry.js");

  assert.match(admin, /\/api\/admin\/session/);
  assert.match(admin, /credentials:'same-origin'/);
  assert.doesNotMatch(admin, /['"]Authorization['"]/);
  assert.match(worker, /__Host-fiiviu_admin_session=/);
  assert.match(worker, /HttpOnly; Secure; SameSite=Strict/);
  assert.match(worker, /providerLoginRateLimitKeys\(request, "admin-login"\)/);
  assert.match(worker, /constantTimeStringEqual\(supplied, expected\)/);
  assert.match(worker, /hasAdminSession\(request, env\)/);
  assert.match(worker, /if \(origin && !allowed\.has\(origin\)\) return json\(\{ error: "Origin not allowed\." \}, 403\)/);
  assert.match(secure, /url\.pathname\.startsWith\("\/api\/admin\/"\)/);
});


test("Stripe Payment Element validates before confirmation and safely handles redirect returns", () => {
  const checkout = read("index.html");
  const returnPage = read("payment-return.html");
  assert.ok(checkout.includes("stripeElements.submit()"));
  assert.ok(checkout.includes("stripe.confirmPayment("));
  assert.ok(checkout.includes('return_url: window.location.origin + "/payment-return.html"'));
  assert.ok(returnPage.includes("payment_intent_client_secret"));
  assert.ok(returnPage.includes('redirectStatus !== "succeeded"'));
  assert.ok(returnPage.includes("/api/finalize-booking"));
  assert.ok(returnPage.includes('credentials: "omit"'));
  assert.ok(returnPage.includes('referrerPolicy: "no-referrer"'));
  assert.ok(returnPage.includes("replaceChildren"));
  assert.doesNotMatch(returnPage, /sk_live_|pk_live_/);
});


test("public Romanian partner/provider/legal URLs are explicitly served by Worker assets", () => {
  const secure = read("secure-entry.js");
  for (const [route, asset] of [
    ["/devino-partener", "/partner-werden.html"],
    ["/inregistrare-furnizor", "/anbieter-register.html"],
    ["/autentificare-furnizor", "/provider.html"],
    ["/legal/termeni-furnizori", "/legal/anbieter-bedingungen.html"],
    ["/legal/termeni-afiliere", "/legal/affiliate-bedingungen.html"],
    ["/legal/date-identificare", "/legal/impressum.html"]
  ]) {
    assert.ok(secure.includes('["' + route + '", "' + asset + '"]'), route + " must resolve to " + asset);
  }
  assert.match(read("wrangler.jsonc"), /"run_worker_first": true/);
  assert.match(secure, /env\.ASSETS\.fetch/);
});

test("Romanian statutory online withdrawal interface records and acknowledges declarations", () => {
  const page = read("withdraw-contract.html");
  const worker = read("worker-entry.js");
  const secure = read("secure-entry.js");
  const migration = read("migrations/029_consumer_withdrawal_declarations.sql");
  const terms = read("legal/termeni-si-conditii.html");
  assert.match(page, /id="withdrawal-form"/);
  assert.match(page, /id="submit"/);
  assert.match(page, /Confirm[aă]ți retragerea/);
  assert.match(page, /\/api\/consumer-withdrawal/);
  assert.match(page, /name="bookingId"/);
  assert.match(page, /name="email"/);
  assert.match(worker, /async function handleConsumerWithdrawal/);
  assert.match(worker, /INSERT OR IGNORE INTO consumer_withdrawal_declarations/);
  assert.match(worker, /confirmation_email_id='__SENDING__'/);
  assert.match(worker, /provider_notification_email_id='__SENDING__'/);
  assert.match(worker, /sendResendEmailWithRetry\(env/);
  assert.match(secure, /\["\/retragere-contract", "\/withdraw-contract.html"\]/);
  assert.match(secure, /url\.pathname === "\/api\/consumer-withdrawal"/);
  assert.match(migration, /provider_notification_email_id TEXT/);
  assert.match(terms, /retragere-contract\?lang=ro/);
  assert.match(terms, /retragere-contract\?lang=en/);
  assert.match(terms, /retragere-contract\?lang=de/);
});


test("Romanian operator identity placeholders are visible before offer booking and at checkout", () => {
  const home = read("index.html");
  assert.match(home, /data-i18n="operator_identity_notice"/);
  assert.match(home, /\[DENUMIREA JURIDICĂ COMPLETĂ\]/);
  assert.match(home, /\[NUMĂR ONRC\]/);
  assert.match(home, /id="checkout-provider-name"/);
});

test("Withdrawal declaration retries reuse the same request ID and provider routing uses booking provider_ref", () => {
  const page = read("withdraw-contract.html");
  const worker = read("worker-entry.js");
  assert.match(page, /let withdrawalRequestId=crypto\.randomUUID\(\)/);
  assert.match(page, /requestId:withdrawalRequestId/);
  assert.match(page, /withdrawalRequestId=crypto\.randomUUID\(\)/);
  assert.match(worker, /SELECT booking_id,customer_name,customer_email,experience_name,provider_ref,booking_date,booking_time FROM bookings/);
  assert.match(worker, /booking\.provider_ref \? await env\.DB\.prepare/);
});

test("new provider registrations collect trader data and remain unpublished until admin verification", () => {
  const worker = read("worker-entry.js");
  const marketplace = read("marketplace-entry.js");
  const page = read("anbieter-register.html");
  const admin = read("admin.html");
  const migration = read("migrations/027_provider_trader_verification.sql");
  const migrationWorkflow = read(".github/workflows/apply-booking-email-migration.yml");
  assert.match(worker, /verificationStatus:"pending"/);
  assert.match(worker, /trader_self_certified/);
  assert.match(worker, /registered_address/);
  assert.match(worker, /trade_register_number/);
  assert.match(worker, /provider_verification_events/);
  assert.match(worker, /Die Anbieterfirma muss zuerst im Anbieterprofil verifiziert werden/);
  assert.match(worker, /verification_status=\?,verification_reviewed_at=CURRENT_TIMESTAMP/);
  assert.match(worker, /UPDATE offers SET active=0,approval_status='rejected'/);
  assert.match(marketplace, /Die Anbieterfirma muss als professioneller Anbieter vollständig verifiziert sein/);
  assert.ok(marketplace.includes("AND p.verification_status='verified'"));
  assert.match(page, /id="traderSelfCertified"/);
  assert.match(page, /name="registered_address"/);
  assert.match(page, /name="trade_register_number"/);
  assert.match(admin, /api\/admin\/provider-directory\?ref=/);
  assert.match(admin, /Als geprüft markieren/);
  assert.match(admin, /Prüfprotokoll/);
  assert.match(worker, /SELECT id,status,note,actor,created_at FROM provider_verification_events/);
  assert.match(worker, /provider_verification_sources/);
  assert.match(worker, /sourceUrl.protocol !== "https:"/);
  assert.match(worker, /source_checked_at/);
  assert.match(admin, /providerVerificationSourceUrl/);
  assert.match(admin, /Prüfquellen/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS provider_verification_events/);
  assert.match(migrationWorkflow, /verification_status/);
  assert.match(migration, /status IN \('pending','verified','rejected'\)/);
});

test("provider verification source validation uses strict date and hostname regexes", () => {
  const worker = read("worker-entry.js");
  assert.ok(worker.includes("/^\\d{4}-\\d{2}-\\d{2}$/"));
  assert.ok(worker.includes("/^(?:\\d{1,3}\\.){3}\\d{1,3}$/"));
  assert.ok(worker.includes("/\\.(?:localhost|local|internal|test|example|invalid)$/"));
});

test("existing providers can securely resubmit company data for verification", () => {
  const worker = read("worker-entry.js");
  const portal = read("provider.html");
  assert.match(worker, /url\.pathname === "\/api\/provider\/profile"/);
  assert.match(worker, /async function handleProviderProfile\(request,env\)/);
  assert.match(worker, /const providerRef=await providerRefFromSession\(request,env\)/);
  assert.match(worker, /verification_status='pending',verification_submitted_at/);
  assert.match(worker, /INSERT INTO provider_verification_events/);
  assert.match(worker, /SELECT provider_ref,company_name,cui,representative_name/);
  assert.match(portal, /id="providerProfilePanel"/);
  assert.match(portal, /id="providerProfileForm"/);
  assert.match(portal, /fetch\('\/api\/provider\/profile'/);
  assert.match(portal, /Trimite datele pentru verificare/);
});

test("admin provider directory is authenticated and verification decisions are audited", () => {
  const source = read("worker-entry.js");
  const start = source.indexOf("async function handleAdminProviderDirectory");
  const end = source.indexOf("async function handleAdminBookings", start);
  assert.ok(start >= 0 && end > start);
  const handler = source.slice(start, end);
  assert.match(source, /url\.pathname === "\/api\/admin\/provider-directory"/);
  assert.match(handler, /isAdminRequest\(request, env\)/);
  assert.match(handler, /SELECT \* FROM providers/);
  assert.match(handler, /SELECT \* FROM offers WHERE provider_ref=\?/);
  assert.match(handler, /FROM bookings WHERE provider_ref=\?/);
  assert.match(handler, /FROM vendor_contract_logs WHERE provider_ref=\?/);
  assert.match(handler, /if \(request\.method === "PATCH"\)/);
  assert.match(handler, /UPDATE providers SET verification_status/);
  assert.match(handler, /INSERT INTO provider_verification_events/);
  for (const path of ["admin.html", "admin/index.html"]) {
    const html = read(path);
    assert.match(html, /id="providerDirectorySection"/);
    assert.match(html, /api\/admin\/provider-directory/);
    assert.match(html, /Vollständiges Profil und Details öffnen/);
    assert.match(html, /Buchungshistorie/);
  }
});

test("public catalogue uses only published provider experiences and marks unverified providers as test-only", () => {
  const home = read("index.html");
  const marketplace = read("marketplace-entry.js");
  assert.match(home, /The API marks offers from not-yet-verified providers as test-only/);
  assert.match(home, /testMode: Number\(offer\.test_mode\) === 1/);
  assert.match(home, /TEST · Noch nicht verifiziert/);
  assert.match(home, /if \(item\.testMode\) \{[\s\S]*?NU ESTE O REZERVARE REALĂ/);
  assert.match(home, /No booking was created and no payment was taken/);
  assert.match(marketplace, /CASE WHEN p\.verification_status='verified' AND p\.trader_self_certified=1/);
  assert.match(home, /id="detail-provider-legal"/);
  assert.match(home, /id="checkout-provider-legal"/);
});

test("public test-only offers do not expose private provider identity; approval still requires full legal identity", () => {
  const marketplace = read("marketplace-entry.js");
  const worker = read("worker-entry.js");
  assert.match(marketplace, /test_mode/);
  assert.match(marketplace, /p\.verification_status='verified' AND p\.trader_self_certified=1/);
  assert.doesNotMatch(marketplace.slice(marketplace.indexOf("async function handlePublicOffers"), marketplace.indexOf("async function createMarketplacePaymentIntent")), /p\.contact_email\s+AS|p\.business_phone|p\.registered_address|p\.trade_register_number|p\.vat_number/);
  assert.match(worker, /if \(status === "verified"\)[\s\S]*?const required = \["company_name","cui","representative_name","contact_email","registered_address","registered_postal_code","registered_city","registered_country","business_phone","trade_register_number"\]/);
  assert.match(worker, /Number\(provider\.trader_self_certified\) !== 1/);
  assert.match(worker, /verification_status='pending'/);
});

test("provider verification requires a customer-facing contact email and featured ranking disclosure", () => {
  const worker = read("worker-entry.js");
  const marketplace = read("marketplace-entry.js");
  const home = read("index.html");
  assert.match(worker, /"contact_email","registered_address"/);
  assert.match(marketplace, /trim\(COALESCE\(p\.contact_email,''\)\)<>''/);
  assert.match(home, /id="featured-ranking-disclosure"/);
  assert.match(home, /Featured category cards are displayed in a fixed order/);
  assert.match(home, /return \["explore", "relax", "nightlife", "adventure", "vip"\]\.flatMap/);
  assert.match(home, /including TEST offers/);
});

test("online withdrawal requires an explicit declaration and records that confirmation", () => {
  const page = read("withdraw-contract.html");
  const worker = read("worker-entry.js");
  const migration = read("migrations/029_consumer_withdrawal_declarations.sql");
  assert.match(page, /name="declarationConfirmed"[^>]*required/);
  assert.match(page, /declarationConfirmed:data\.declarationConfirmed==="on"/);
  assert.match(worker, /body\?\.declarationConfirmed !== true/);
  assert.match(worker, /declaration_confirmed/);
  assert.match(migration, /declaration_confirmed INTEGER NOT NULL DEFAULT 0/);
});

test("public catalog never selects private provider phone or registration details", () => {
  const source = read("marketplace-entry.js");
  const publicCatalog = source.slice(source.indexOf("async function handlePublicOffers"), source.indexOf("async function createMarketplacePaymentIntent"));
  assert.equal(publicCatalog.includes("p.phone"), false);
  assert.equal(publicCatalog.includes("p.business_phone"), false);
  assert.equal(publicCatalog.includes("p.contact_email AS"), false);
  assert.equal(publicCatalog.includes("p.registered_address"), false);
  assert.match(publicCatalog, /FROM experiences e/);
  assert.match(publicCatalog, /e\.status='published'/);
  assert.match(publicCatalog, /old-town-walk.*bike-bucharest.*therme-vip.*night-out.*kart-grand-prix/);
  assert.doesNotMatch(publicCatalog, /FROM offers o|legacyOffers|source:"offer"/);
  assert.match(publicCatalog, /AS test_mode/);
  assert.match(publicCatalog, /duration:"",guide_language:""/);
});

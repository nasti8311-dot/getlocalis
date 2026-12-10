import test from "node:test";
import assert from "node:assert/strict";
import { sendWebPush } from "../web-push.js";
import fs from "node:fs";

const privateKey = "MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgI0xupWag5XMiZFdf-Md9Hp7-J2uuqc7yEV4tHUS4jCChRANCAAQth10ZGiyevzPjz174RUM8L56L0l00lD0Woc4VwDtkHag_Yk0_BwHmsoDqvL_-Z3QsFB7021KgEZo048dZnfXY";
const bytes = value => new Uint8Array(value);
const concat = (...parts) => {
  const output = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) { output.set(part, offset); offset += part.length; }
  return output;
};
const decode = value => {
  const raw = atob(value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4));
  return Uint8Array.from(raw, char => char.charCodeAt(0));
};
async function hmac(keyBytes, data) {
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return bytes(await crypto.subtle.sign("HMAC", key, data));
}
async function expand(prk, info, length) {
  const chunks = [];
  let previous = new Uint8Array(0), total = 0;
  for (let counter = 1; total < length; counter++) {
    previous = await hmac(prk, concat(previous, info, new Uint8Array([counter])));
    chunks.push(previous); total += previous.length;
  }
  return concat(...chunks).slice(0, length);
}

test("Web Push encrypts payload using aes128gcm and signs VAPID authorization", async () => {
  const receiver = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const receiverPublic = bytes(await crypto.subtle.exportKey("raw", receiver.publicKey));
  const authSecret = crypto.getRandomValues(new Uint8Array(16));
  const subscription = {
    endpoint: "https://fcm.googleapis.com/fake-subscription",
    keys: { p256dh: Buffer.from(receiverPublic).toString("base64url"), auth: Buffer.from(authSecret).toString("base64url") }
  };
  const payload = { title: "Rezervare nouă", body: "Test", url: "https://fiiviu.ro/provider?booking=FV-TEST" };
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (url, options) => {
    captured = { url, options };
    return new Response(null, { status: 201 });
  };
  try {
    const result = await sendWebPush({ VAPID_PRIVATE_KEY: privateKey }, subscription, payload);
    assert.deepEqual(result, { ok: true, status: 201 });
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(captured.url, subscription.endpoint);
  assert.match(captured.options.headers.Authorization, /^vapid t=/);
  assert.equal(captured.options.headers["Content-Encoding"], "aes128gcm");
  const encrypted = bytes(captured.options.body);
  const salt = encrypted.slice(0, 16);
  const recordSize = new DataView(encrypted.buffer, encrypted.byteOffset + 16, 4).getUint32(0);
  assert.equal(recordSize, 4096);
  const keyLength = encrypted[20];
  assert.equal(keyLength, 65);
  const senderPublic = encrypted.slice(21, 21 + keyLength);
  const ciphertext = encrypted.slice(21 + keyLength);
  const senderKey = await crypto.subtle.importKey("raw", senderPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const sharedSecret = bytes(await crypto.subtle.deriveBits({ name: "ECDH", public: senderKey }, receiver.privateKey, 256));
  const authPrk = await hmac(authSecret, sharedSecret);
  const ikm = await expand(authPrk, concat(new TextEncoder().encode("WebPush: info\0"), receiverPublic, senderPublic), 32);
  const prk = await hmac(salt, ikm);
  const cek = await expand(prk, new TextEncoder().encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await expand(prk, new TextEncoder().encode("Content-Encoding: nonce\0"), 12);
  const aesKey = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const cleartext = bytes(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, aesKey, ciphertext));
  assert.equal(cleartext.at(-1), 2);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(cleartext.slice(0, -1))), payload);
});

test("provider push is isolated from e-mail and guarded by provider sessions", () => {
  const worker = fs.readFileSync("worker-entry.js", "utf8");
  const page = fs.readFileSync("provider.html", "utf8");
  const serviceWorker = fs.readFileSync("sw.js", "utf8");
  const migration = fs.readFileSync("migrations/024_provider_web_push.sql", "utf8");
  assert.match(worker, /authenticateProviderSession\(request,env\)/);
  assert.match(worker, /sendProviderBookingPush\(env, booking\)/);
  assert.match(worker, /provider_push_notifications/);
  assert.match(worker, /Unsupported push endpoint/);
  assert.match(page, /providerPushEnable/);
  assert.match(page, /pushManager\.subscribe/);
  assert.match(serviceWorker, /addEventListener\("push"/);
  assert.match(serviceWorker, /addEventListener\("notificationclick"/);
  assert.match(migration, /provider_push_subscriptions/);
  assert.match(migration, /provider_push_notifications/);
});


test("provider test booking INSERT binds exactly one value per placeholder", () => {
  const worker = fs.readFileSync("worker-entry.js", "utf8");
  const start = worker.indexOf("async function handleProviderTestBooking");
  const end = worker.indexOf("async function handleProviderAccountCancellation", start);
  assert.ok(start >= 0 && end > start, "test booking handler must exist");
  const handler = worker.slice(start, end);
  const insertStart = handler.indexOf("INSERT INTO bookings (");
  const valuesStart = handler.indexOf(") VALUES (", insertStart);
  const valuesEnd = handler.indexOf("`", valuesStart);
  const bindStart = handler.indexOf(").bind(", valuesEnd);
  const bindEnd = handler.indexOf(").run();", bindStart);
  assert.ok(insertStart >= 0 && valuesStart > insertStart && valuesEnd > valuesStart && bindStart > valuesEnd && bindEnd > bindStart);
  const columns = handler.slice(insertStart + "INSERT INTO bookings (".length, valuesStart).split(",").map(value => value.trim());
  const sqlValues = handler.slice(valuesStart + ") VALUES (".length, valuesEnd).split(",").map(value => value.trim());
  const boundValues = handler.slice(bindStart + ").bind(".length, bindEnd).split(",").map(value => value.trim());
  const placeholders = sqlValues.filter(value => value === "?").length;
  assert.equal(columns.length, sqlValues.length, "INSERT column and value counts must match");
  assert.equal(placeholders, boundValues.length, "every SQL placeholder must have a bound value");
});


test("provider edits only require admin review when customer-facing offer content changes", async () => {
  const worker = fs.readFileSync(new URL("../worker-entry.js", import.meta.url), "utf8");
  const admin = fs.readFileSync(new URL("../admin.html", import.meta.url), "utf8");
  const provider = fs.readFileSync(new URL("../provider.html", import.meta.url), "utf8");
  const start = worker.indexOf("const nextContent={", worker.indexOf("async function handleProviderExperiences"));
  const end = worker.indexOf("const approvalStatus=contentChanged?", start);
  assert.ok(start >= 0 && end > start, "provider update must compare the existing offer with incoming content");
  const reviewFields = worker.slice(start, end);
  for (const field of ["title", "description", "price_cents", "currency", "category", "duration", "meeting_address", "image_url", "pay_on_site_cash"]) {
    assert.match(reviewFields, new RegExp("\\b" + field + "\\b"), field + " must require review when changed");
  }
  for (const operationalField of ["capacity:", "available_times:", "availability_rules:"]) {
    assert.doesNotMatch(reviewFields, new RegExp(operationalField), operationalField + " must not trigger review");
  }
  assert.match(worker, /approvalStatus=contentChanged\?"pending":String\(existing\.approval_status\|\|"approved"\)/);
  assert.match(worker, /if\(contentChanged\)await notifyAdminExperienceSubmission/);
  assert.match(worker, /SELECT o\.\*,p\.name AS provider_name,p\.active AS provider_active FROM offers o LEFT JOIN providers p/);
  for (const field of ["available_times", "capacity", "meeting_address", "meeting_instructions", "availability_rules", "pay_on_site_cash", "pay_on_site_card"]) {
    assert.ok(admin.includes("x." + field), "admin approval preview must show " + field);
  }
  assert.match(provider, /d\.reviewRequired!==false/);
});

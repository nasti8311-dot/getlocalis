function fnv1a(value) {
  let hash = 0x811c9dc5;
  for (const char of String(value)) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

const DEMO_PREVIEW_HOST = "getlocalis-preview.nasti8311.workers.dev";

export function isDemoConnectSimulationEnabled(env) {
  const secret = String(env?.STRIPE_SECRET_KEY || "").trim();
  const mode = String(env?.STRIPE_MODE || "").trim().toLowerCase();
  const appUrl = String(env?.PUBLIC_APP_URL || "").trim();
  let hostname = "";
  try { hostname = new URL(appUrl).hostname.toLowerCase(); } catch {}
  return String(env?.DEMO_MODE || "").trim().toLowerCase() === "true" &&
    mode === "test" && secret.startsWith("sk_test_") &&
    (hostname === DEMO_PREVIEW_HOST || hostname === "localhost");
}

export function demoRecipientAccountId(kind, ref) {
  if (!["provider", "partner"].includes(String(kind))) throw new Error("Unsupported demo recipient kind.");
  const cleanRef = String(ref || "").trim();
  if (!cleanRef || cleanRef.length > 128) throw new Error("A valid demo recipient reference is required.");
  return "demo_" + kind + "_" + fnv1a(cleanRef);
}

export function isDemoRecipientAccountId(value) {
  return /^demo_(provider|partner)_[a-f0-9]{8}$/.test(String(value || ""));
}

export function createDemoTransfer(env, { amountCents, currency, destination, idempotencyKey }) {
  if (!isDemoConnectSimulationEnabled(env)) throw new Error("Demo transfers are disabled outside the isolated test preview.");
  if (!isDemoRecipientAccountId(destination)) throw new Error("Demo transfers require a synthetic demo recipient.");
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) throw new Error("Demo transfer amount must be positive integer cents.");
  const code = String(idempotencyKey || "").trim();
  if (!code) throw new Error("Demo transfer requires an idempotency key.");
  return { id: "demo_transfer_" + fnv1a(code), amount: amountCents, currency: String(currency || "eur").toLowerCase(), destination, simulated: true };
}

export function createDemoTransferReversal(env, { transferId, amountCents, idempotencyKey }) {
  if (!isDemoConnectSimulationEnabled(env)) throw new Error("Demo transfer reversals are disabled outside the isolated test preview.");
  if (!/^demo_transfer_[a-f0-9]{8}$/.test(String(transferId || ""))) throw new Error("Only simulated demo transfers can be reversed by the demo adapter.");
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) throw new Error("Demo reversal amount must be positive integer cents.");
  const code = String(idempotencyKey || "").trim();
  if (!code) throw new Error("Demo reversal requires an idempotency key.");
  return { id: "demo_reversal_" + fnv1a(code), transfer: transferId, amount: amountCents, simulated: true };
}

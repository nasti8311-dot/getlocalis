const STRIPE_API_BASE = "https://api.stripe.com";
const STRIPE_API_VERSION = "2026-08-26.dahlia";

function connectedAccountId(value) {
  const id = String(value || "").trim();
  if (!/^acct_[A-Za-z0-9]+$/.test(id)) throw new Error("A valid provider connected account is required.");
  return id;
}

function requestHeaders(env, accountId, json = false, idempotencyKey = "") {
  const secret = String(env?.STRIPE_SECRET_KEY || "").trim();
  if (!secret) throw new Error("Stripe secret key is not configured.");
  const headers = {
    Authorization: "Bearer " + secret,
    "Stripe-Version": STRIPE_API_VERSION,
    "Stripe-Account": connectedAccountId(accountId),
    ...(json ? { "Content-Type": "application/x-www-form-urlencoded" } : {})
  };
  if (idempotencyKey) headers["Idempotency-Key"] = String(idempotencyKey);
  return headers;
}

async function stripeRequest(env, accountId, path, { method = "GET", body, idempotencyKey } = {}) {
  const response = await fetch(STRIPE_API_BASE + path, {
    method,
    headers: requestHeaders(env, accountId, body !== undefined, idempotencyKey),
    ...(body !== undefined ? { body } : {})
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload?.error?.message || "Stripe connected-account request failed.");
    error.code = String(payload?.error?.code || "");
    error.status = response.status;
    throw error;
  }
  return payload;
}

/**
 * Create a PaymentIntent on the provider's connected account (Direct Charge).
 * Amount and application fee must be calculated and validated by trusted
 * server code before this function is called; browser values are never trusted.
 */
export async function createProviderDirectChargePaymentIntent(env, {
  providerAccountId, amountCents, currency, applicationFeeCents, metadata,
  idempotencyKey
}) {
  const amount = Number(amountCents);
  const fee = Number(applicationFeeCents);
  const code = String(currency || "").toLowerCase();
  if (!Number.isSafeInteger(amount) || amount < 50 ||
      !Number.isSafeInteger(fee) || fee < 1 || fee >= amount ||
      !["eur", "ron", "usd", "gbp"].includes(code)) {
    throw new Error("Invalid direct-charge amount, application fee, or currency.");
  }
  if (!idempotencyKey || String(idempotencyKey).length > 255) {
    throw new Error("A stable direct-charge idempotency key is required.");
  }
  const params = new URLSearchParams();
  params.set("amount", String(amount));
  params.set("currency", code);
  params.set("application_fee_amount", String(fee));
  params.set("automatic_payment_methods[enabled]", "true");
  for (const [key, value] of Object.entries(metadata || {})) {
    if (!/^[a-zA-Z0-9_]{1,40}$/.test(key)) continue;
    if (value === undefined || value === null) continue;
    params.set("metadata[" + key + "]", String(value).slice(0, 500));
  }
  return stripeRequest(env, providerAccountId, "/v1/payment_intents", {
    method: "POST",
    body: params,
    idempotencyKey: "fiiviu-direct-charge-v1-" + String(idempotencyKey)
  });
}

export async function retrieveProviderDirectChargePaymentIntent(env, providerAccountId, paymentIntentId) {
  const id = String(paymentIntentId || "").trim();
  if (!/^pi_[A-Za-z0-9]+$/.test(id)) throw new Error("A valid PaymentIntent ID is required.");
  return stripeRequest(env, providerAccountId, "/v1/payment_intents/" + encodeURIComponent(id) + "?expand[]=payment_method");
}

/**
 * Full direct-charge refund. The connected-account context is mandatory and
 * refund_application_fee returns FiiViu's application fee for this booking.
 */
export async function refundProviderDirectChargePaymentIntent(env, {
  providerAccountId, paymentIntentId, idempotencyKey
}) {
  const id = String(paymentIntentId || "").trim();
  if (!/^pi_[A-Za-z0-9]+$/.test(id)) throw new Error("A valid PaymentIntent ID is required.");
  if (!idempotencyKey || String(idempotencyKey).length > 200) {
    throw new Error("A stable refund idempotency key is required.");
  }
  const params = new URLSearchParams();
  params.set("payment_intent", id);
  params.set("refund_application_fee", "true");
  return stripeRequest(env, providerAccountId, "/v1/refunds", {
    method: "POST",
    body: params,
    idempotencyKey: "fiiviu-direct-refund-v1-" + String(idempotencyKey)
  });
}

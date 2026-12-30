const STRIPE_API_BASE = "https://api.stripe.com";
const STRIPE_API_VERSION = "2026-08-26.dahlia";

function validateAccountId(value) {
  const id = String(value || "").trim();
  if (!/^acct_[A-Za-z0-9]+$/.test(id)) throw new Error("A valid provider connected account is required.");
  return id;
}

function validatePayment({ amountCents, currency, idempotencyKey }) {
  const amount = Number(amountCents);
  const code = String(currency || "").toLowerCase();
  if (!Number.isSafeInteger(amount) || amount < 50 || !["eur", "ron", "usd", "gbp"].includes(code)) {
    throw new Error("Invalid marketplace charge amount or currency.");
  }
  if (!idempotencyKey || String(idempotencyKey).length > 180) {
    throw new Error("A stable marketplace payment idempotency key is required.");
  }
  return { amount, code };
}

async function stripePlatformRequest(env, path, body, idempotencyKey) {
  const secret = String(env?.STRIPE_SECRET_KEY || "").trim();
  if (!secret) throw new Error("Stripe secret key is not configured.");
  const response = await fetch(STRIPE_API_BASE + path, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + secret,
      "Stripe-Version": STRIPE_API_VERSION,
      "Content-Type": "application/x-www-form-urlencoded",
      "Idempotency-Key": String(idempotencyKey)
    },
    body
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload?.error?.message || "Stripe platform payment request failed.");
    error.code = String(payload?.error?.code || "");
    error.status = response.status;
    throw error;
  }
  return payload;
}

/**
 * Create the full-value charge on FiiViu's platform account. The provider is
 * designated as settlement merchant, but neither provider nor affiliate funds
 * are transferred here. Transfers are created only after auditable completion.
 */
export async function createProviderHeldPaymentIntent(env, {
  providerAccountId, amountCents, currency, metadata, bookingId, idempotencyKey
}) {
  const provider = validateAccountId(providerAccountId);
  const { amount, code } = validatePayment({ amountCents, currency, idempotencyKey });
  const booking = String(bookingId || metadata?.booking_id || "").trim();
  if (!/^FV-[A-F0-9]{12}$/.test(booking)) throw new Error("A valid FiiViu booking ID is required.");
  const params = new URLSearchParams();
  params.set("amount", String(amount));
  params.set("currency", code);
  params.set("on_behalf_of", provider);
  params.set("transfer_group", booking);
  params.set("automatic_payment_methods[enabled]", "true");
  for (const [key, value] of Object.entries(metadata || {})) {
    if (!/^[a-zA-Z0-9_]{1,40}$/.test(key) || value === undefined || value === null) continue;
    params.set("metadata[" + key + "]", String(value).slice(0, 500));
  }
  params.set("metadata[fiiviu_checkout]", "1");
  params.set("metadata[payment_model]", "connect_separate_charges_transfers_v1");
  params.set("metadata[booking_id]", booking);
  params.set("metadata[provider_connect_account_id]", provider);
  return stripePlatformRequest(
    env,
    "/v1/payment_intents",
    params,
    "fiiviu-held-sct-v2-" + String(idempotencyKey)
  );
}

export async function refundProviderHeldPaymentIntent(env, { paymentIntentId, idempotencyKey }) {
  const id = String(paymentIntentId || "").trim();
  if (!/^pi_[A-Za-z0-9]+$/.test(id)) throw new Error("A valid PaymentIntent ID is required.");
  if (!idempotencyKey || String(idempotencyKey).length > 180) throw new Error("A stable refund idempotency key is required.");
  return stripePlatformRequest(
    env,
    "/v1/refunds",
    new URLSearchParams({ payment_intent: id }),
    "fiiviu-held-sct-refund-v2-" + String(idempotencyKey)
  );
}

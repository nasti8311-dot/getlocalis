import test from "node:test";
import assert from "node:assert/strict";
import { createProviderHeldPaymentIntent, refundProviderHeldPaymentIntent } from "../stripe-connect-held-payments.js";

test("creates a platform-side held charge with provider settlement merchant and no immediate transfer", async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options, params: new URLSearchParams(options.body) };
    return new Response(JSON.stringify({ id: "pi_held123", client_secret: "pi_secret", status: "requires_payment_method" }), { status: 200 });
  };
  try {
    const result = await createProviderHeldPaymentIntent(
      { STRIPE_SECRET_KEY: "sk_test_example" },
      {
        providerAccountId: "acct_provider123",
        amountCents: 10000,
        currency: "eur",
        bookingId: "FV-ABCDEF123456",
        idempotencyKey: "FV-ABCDEF123456",
        metadata: {
          provider_due_cents: 8000,
          fiiviu_fee_cents: 1500,
          partner_due_cents: 500,
          partner_ref: "PARTNER001"
        }
      }
    );
    assert.equal(result.id, "pi_held123");
    assert.equal(request.url, "https://api.stripe.com/v1/payment_intents");
    assert.equal(request.options.headers["Stripe-Account"], undefined);
    assert.equal(request.options.headers["Idempotency-Key"], "fiiviu-held-sct-v2-FV-ABCDEF123456");
    assert.equal(request.params.get("amount"), "10000");
    assert.equal(request.params.get("on_behalf_of"), "acct_provider123");
    assert.equal(request.params.get("transfer_group"), "FV-ABCDEF123456");
    assert.equal(request.params.get("application_fee_amount"), null);
    assert.equal(request.params.get("transfer_data[destination]"), null);
    assert.equal(request.params.get("metadata[payment_model]"), "connect_separate_charges_transfers_v1");
    assert.equal(request.params.get("metadata[provider_due_cents]"), "8000");
    assert.equal(request.params.get("metadata[partner_due_cents]"), "500");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects invalid provider, booking, amount and idempotency before contacting Stripe", async () => {
  const originalFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => { called = true; throw new Error("unexpected network call"); };
  try {
    const base = {
      providerAccountId: "acct_provider123",
      amountCents: 10000,
      currency: "eur",
      bookingId: "FV-ABCDEF123456",
      idempotencyKey: "booking-1",
      metadata: {}
    };
    await assert.rejects(createProviderHeldPaymentIntent({ STRIPE_SECRET_KEY: "sk_test" }, { ...base, providerAccountId: "bad" }));
    await assert.rejects(createProviderHeldPaymentIntent({ STRIPE_SECRET_KEY: "sk_test" }, { ...base, bookingId: "bad" }));
    await assert.rejects(createProviderHeldPaymentIntent({ STRIPE_SECRET_KEY: "sk_test" }, { ...base, amountCents: 49 }));
    await assert.rejects(createProviderHeldPaymentIntent({ STRIPE_SECRET_KEY: "sk_test" }, { ...base, idempotencyKey: "" }));
    assert.equal(called, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("refunds the platform-side held PaymentIntent without a connected-account header", async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options, params: new URLSearchParams(options.body) };
    return new Response(JSON.stringify({ id: "re_held123", status: "succeeded" }), { status: 200 });
  };
  try {
    const result = await refundProviderHeldPaymentIntent(
      { STRIPE_SECRET_KEY: "sk_test_example" },
      { paymentIntentId: "pi_held123", idempotencyKey: "cancel-123" }
    );
    assert.equal(result.status, "succeeded");
    assert.equal(request.url, "https://api.stripe.com/v1/refunds");
    assert.equal(request.options.headers["Stripe-Account"], undefined);
    assert.equal(request.params.get("payment_intent"), "pi_held123");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

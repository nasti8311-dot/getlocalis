import test from "node:test";
import assert from "node:assert/strict";
import {
  createProviderDirectChargePaymentIntent,
  retrieveProviderDirectChargePaymentIntent,
  refundProviderDirectChargePaymentIntent
} from "../stripe-connect-direct-payments.js";

test("creates a direct-charge PaymentIntent in the provider account with the agreed application fee", async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options, params: new URLSearchParams(options.body) };
    return new Response(JSON.stringify({ id: "pi_direct123", client_secret: "pi_secret" }), { status: 200 });
  };
  try {
    const result = await createProviderDirectChargePaymentIntent(
      { STRIPE_SECRET_KEY: "sk_test_example" },
      {
        providerAccountId: "acct_provider123",
        amountCents: 10000,
        currency: "eur",
        applicationFeeCents: 2000,
        metadata: { fiiviu_checkout: "1", payment_model: "connect_direct_charge_v1", booking_id: "FV-ABCDEF123456" },
        idempotencyKey: "FV-ABCDEF123456"
      }
    );
    assert.equal(result.id, "pi_direct123");
    assert.equal(request.url, "https://api.stripe.com/v1/payment_intents");
    assert.equal(request.options.headers["Stripe-Account"], "acct_provider123");
    assert.equal(request.options.headers["Idempotency-Key"], "fiiviu-direct-charge-v1-FV-ABCDEF123456");
    assert.equal(request.params.get("amount"), "10000");
    assert.equal(request.params.get("application_fee_amount"), "2000");
    assert.equal(request.params.get("metadata[payment_model]"), "connect_direct_charge_v1");
    assert.equal(request.params.get("transfer_data[destination]"), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects malformed or browser-manipulated direct-charge amounts before Stripe is called", async () => {
  const originalFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => { called = true; throw new Error("unexpected network call"); };
  try {
    const base = { providerAccountId: "acct_provider123", amountCents: 10000, currency: "eur", applicationFeeCents: 2000, metadata: {}, idempotencyKey: "booking-1" };
    await assert.rejects(createProviderDirectChargePaymentIntent({ STRIPE_SECRET_KEY: "sk_test" }, { ...base, applicationFeeCents: 10000 }));
    await assert.rejects(createProviderDirectChargePaymentIntent({ STRIPE_SECRET_KEY: "sk_test" }, { ...base, amountCents: 49 }));
    await assert.rejects(createProviderDirectChargePaymentIntent({ STRIPE_SECRET_KEY: "sk_test" }, { ...base, providerAccountId: "not-an-account" }));
    await assert.rejects(createProviderDirectChargePaymentIntent({ STRIPE_SECRET_KEY: "sk_test" }, { ...base, idempotencyKey: "" }));
    assert.equal(called, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("retrieves a PaymentIntent in the same connected-account context", async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return new Response(JSON.stringify({ id: "pi_direct123", status: "succeeded" }), { status: 200 });
  };
  try {
    await retrieveProviderDirectChargePaymentIntent({ STRIPE_SECRET_KEY: "sk_test" }, "acct_provider123", "pi_direct123");
    assert.equal(request.options.headers["Stripe-Account"], "acct_provider123");
    assert.equal(request.url, "https://api.stripe.com/v1/payment_intents/pi_direct123?expand[]=payment_method");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("full refund occurs in provider context and explicitly refunds FiiViu's application fee", async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options, params: new URLSearchParams(options.body) };
    return new Response(JSON.stringify({ id: "re_direct_123", status: "succeeded" }), { status: 200 });
  };
  try {
    const result = await refundProviderDirectChargePaymentIntent(
      { STRIPE_SECRET_KEY: "sk_test" },
      { providerAccountId: "acct_provider123", paymentIntentId: "pi_direct123", idempotencyKey: "cancel-token-123" }
    );
    assert.equal(result.status, "succeeded");
    assert.equal(request.options.headers["Stripe-Account"], "acct_provider123");
    assert.equal(request.options.headers["Idempotency-Key"], "fiiviu-direct-refund-v1-cancel-token-123");
    assert.equal(request.params.get("payment_intent"), "pi_direct123");
    assert.equal(request.params.get("refund_application_fee"), "true");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

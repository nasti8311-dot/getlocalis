import test from "node:test";
import assert from "node:assert/strict";
import {
  createMarketplaceMerchantAccount,
  marketplaceMerchantStatus
} from "../stripe-connect-v2-direct-charge.js";
import {
  createProviderDirectChargePaymentIntent,
  refundProviderDirectChargePaymentIntent
} from "../stripe-connect-direct-payments.js";
import { calculateDirectChargeShares } from "../marketplace-direct-charges.js";

const env = { STRIPE_SECRET_KEY: "sk_test_fiiviu_synthetic_only" };

function withStripeFetch(handler, run) {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), ...options });
    const result = await handler(String(url), options, calls.length - 1);
    return new Response(JSON.stringify(result.body), {
      status: result.status || 200,
      headers: { "Content-Type": "application/json" }
    });
  };
  return run(calls).finally(() => { globalThis.fetch = originalFetch; });
}

test("synthetic Romanian provider Merchant is created in test mode without real identity data", async () => {
  await withStripeFetch(async (url, options) => {
    assert.equal(url, "https://api.stripe.com/v2/core/accounts");
    assert.equal(options.method, "POST");
    assert.equal(options.headers.Authorization, "Bearer " + env.STRIPE_SECRET_KEY);
    assert.match(options.headers["Stripe-Version"], /^2026-/);
    const body = JSON.parse(options.body);
    assert.equal(body.identity.country, "RO");
    assert.equal(body.identity.entity_type, "company");
    assert.equal(body.configuration.merchant.capabilities.card_payments.requested, true);
    assert.equal(body.defaults.responsibilities.fees_collector, "application");
    assert.equal(body.defaults.responsibilities.losses_collector, "stripe");
    assert.equal(body.metadata.fiiviu_account_role, "direct_charge_merchant_v1");
    assert.equal(body.metadata.fiiviu_provider_ref, "TEST_PROVIDER_ONLY");
    assert.equal(body.contact_email, "provider@example.invalid");
    assert.equal(body.display_name, "FiiViu Synthetic Provider");
    return { body: {
      id: "acct_syntheticmerchant123",
      configuration: { merchant: { capabilities: { card_payments: { status: "active" } } } },
      requirements: {}
    } };
  }, async calls => {
    const account = await createMarketplaceMerchantAccount(env, {
      providerRef: "TEST_PROVIDER_ONLY",
      displayName: "FiiViu Synthetic Provider",
      email: "provider@example.invalid",
      businessType: "company"
    });
    assert.equal(calls.length, 1);
    assert.equal(marketplaceMerchantStatus(account).cardPaymentsActive, true);
  });
});

test("synthetic direct checkout uses provider context and correct 80/20 application fee", async () => {
  const shares = calculateDirectChargeShares(10000, false);
  await withStripeFetch(async (url, options) => {
    assert.equal(url, "https://api.stripe.com/v1/payment_intents");
    assert.equal(options.method, "POST");
    assert.equal(options.headers["Stripe-Account"], "acct_syntheticmerchant123");
    assert.equal(options.headers["Idempotency-Key"], "fiiviu-direct-charge-v1-test-booking-direct");
    const params = new URLSearchParams(options.body);
    assert.equal(params.get("amount"), "10000");
    assert.equal(params.get("application_fee_amount"), String(shares.fiiviu));
    assert.equal(params.get("currency"), "eur");
    assert.equal(params.get("metadata[payment_model]"), "connect_direct_charge_v1");
    return { body: { id: "pi_synthetic_direct", status: "requires_payment_method" } };
  }, async calls => {
    const intent = await createProviderDirectChargePaymentIntent(env, {
      providerAccountId: "acct_syntheticmerchant123",
      amountCents: 10000,
      currency: "eur",
      applicationFeeCents: shares.fiiviu,
      metadata: { payment_model: "connect_direct_charge_v1", booking_id: "FV-TEST0000001" },
      idempotencyKey: "test-booking-direct"
    });
    assert.equal(intent.id, "pi_synthetic_direct");
    assert.equal(calls.length, 1);
  });
});

test("synthetic affiliate checkout charges 20% total application fee for 15/5 split", () => {
  const shares = calculateDirectChargeShares(10000, true);
  assert.deepEqual(shares, {
    total: 10000,
    provider: 8000,
    fiiviu: 1500,
    affiliate: 500
  });
  assert.equal(shares.fiiviu + shares.affiliate, 2000);
});

test("synthetic full refund reverses the application fee in provider account context", async () => {
  await withStripeFetch(async (url, options) => {
    assert.equal(url, "https://api.stripe.com/v1/refunds");
    assert.equal(options.method, "POST");
    assert.equal(options.headers["Stripe-Account"], "acct_syntheticmerchant123");
    assert.equal(options.headers["Idempotency-Key"], "fiiviu-direct-refund-v1-test-booking-refund");
    const params = new URLSearchParams(options.body);
    assert.equal(params.get("payment_intent"), "pi_synthetic_direct");
    assert.equal(params.get("refund_application_fee"), "true");
    return { body: { id: "re_synthetic_refund", status: "succeeded" } };
  }, async calls => {
    const refund = await refundProviderDirectChargePaymentIntent(env, {
      providerAccountId: "acct_syntheticmerchant123",
      paymentIntentId: "pi_synthetic_direct",
      idempotencyKey: "test-booking-refund"
    });
    assert.equal(refund.status, "succeeded");
    assert.equal(calls.length, 1);
  });
});

test("synthetic Stripe flow refuses non-test credentials before making requests", async () => {
  let requested = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { requested = true; throw new Error("unexpected network call"); };
  try {
    await assert.rejects(
      createMarketplaceMerchantAccount({ STRIPE_SECRET_KEY: "sk_live_not_allowed" }, {
        providerRef: "TEST_PROVIDER_ONLY",
        displayName: "FiiViu Synthetic Provider",
        email: "provider@example.invalid",
        businessType: "company"
      }),
      /unexpected network call/
    );
    assert.equal(requested, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

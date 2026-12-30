import test from "node:test";
import assert from "node:assert/strict";
import {
  createMarketplaceMerchantAccount,
  marketplaceMerchantStatus
} from "../stripe-connect-v2-direct-charge.js";
import {
  createProviderHeldPaymentIntent,
  refundProviderHeldPaymentIntent
} from "../stripe-connect-held-payments.js";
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

test("synthetic Romanian provider requests dual Merchant/Recipient capability in test mode", async () => {
  await withStripeFetch(async (url, options) => {
    assert.equal(url, "https://api.stripe.com/v2/core/accounts");
    assert.equal(options.method, "POST");
    assert.equal(options.headers.Authorization, "Bearer " + env.STRIPE_SECRET_KEY);
    assert.match(options.headers["Stripe-Version"], /^2026-/);
    const body = JSON.parse(options.body);
    assert.equal(body.identity.country, "RO");
    assert.equal(body.identity.entity_type, "company");
    assert.equal(body.configuration.merchant.capabilities.card_payments.requested, true);
    assert.equal(body.configuration.recipient.capabilities.stripe_balance.stripe_transfers.requested, true);
    assert.equal(body.defaults.responsibilities.fees_collector, "application");
    assert.equal(body.defaults.responsibilities.losses_collector, "stripe");
    assert.equal(body.metadata.fiiviu_account_role, "sct_settlement_merchant_recipient_v2");
    assert.equal(body.metadata.fiiviu_provider_ref, "TEST_PROVIDER_ONLY");
    assert.equal(body.contact_email, "provider@example.invalid");
    assert.equal(body.display_name, "FiiViu Synthetic Provider");
    return { body: {
      id: "acct_syntheticmerchant123",
      configuration: {
        merchant: { capabilities: { card_payments: { status: "active" } } },
        recipient: { capabilities: { stripe_balance: {
          stripe_transfers: { status: "active" }, payouts: { status: "active" }
        } } }
      },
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
    assert.deepEqual(marketplaceMerchantStatus(account), {
      cardPaymentsActive: true, transfersActive: true, payoutsActive: true,
      status: "verified", requirements: {}
    });
  });
});

test("synthetic held checkout creates a platform SCT charge with provider on_behalf_of and no immediate transfer", async () => {
  const shares = calculateDirectChargeShares(10000, false);
  await withStripeFetch(async (url, options) => {
    assert.equal(url, "https://api.stripe.com/v1/payment_intents");
    assert.equal(options.method, "POST");
    assert.equal(options.headers["Stripe-Account"], undefined);
    assert.equal(options.headers["Idempotency-Key"], "fiiviu-held-sct-v2-test-booking-direct");
    const params = new URLSearchParams(options.body);
    assert.equal(params.get("amount"), "10000");
    assert.equal(params.get("currency"), "eur");
    assert.equal(params.get("on_behalf_of"), "acct_syntheticmerchant123");
    assert.equal(params.get("transfer_group"), "FV-ABCDEF123456");
    assert.equal(params.get("application_fee_amount"), null);
    assert.equal(params.get("transfer_data[destination]"), null);
    assert.equal(params.get("metadata[payment_model]"), "connect_separate_charges_transfers_v1");
    assert.equal(params.get("metadata[provider_due_cents]"), String(shares.provider));
    return { body: { id: "pi_syntheticheld123", status: "requires_payment_method" } };
  }, async calls => {
    const intent = await createProviderHeldPaymentIntent(env, {
      providerAccountId: "acct_syntheticmerchant123",
      amountCents: 10000,
      currency: "eur",
      bookingId: "FV-ABCDEF123456",
      metadata: {
        payment_model: "connect_separate_charges_transfers_v1",
        provider_due_cents: shares.provider,
        fiiviu_fee_cents: shares.fiiviu,
        partner_due_cents: shares.affiliate
      },
      idempotencyKey: "test-booking-direct"
    });
    assert.equal(intent.id, "pi_syntheticheld123");
    assert.equal(calls.length, 1);
  });
});

test("synthetic affiliate checkout preserves the 80/15/5 gross split", () => {
  const shares = calculateDirectChargeShares(10000, true);
  assert.deepEqual(shares, {
    total: 10000,
    provider: 8000,
    fiiviu: 1500,
    affiliate: 500
  });
  assert.equal(shares.provider + shares.fiiviu + shares.affiliate, 10000);
});

test("synthetic full refund acts on the platform PaymentIntent, not provider context", async () => {
  await withStripeFetch(async (url, options) => {
    assert.equal(url, "https://api.stripe.com/v1/refunds");
    assert.equal(options.method, "POST");
    assert.equal(options.headers["Stripe-Account"], undefined);
    assert.equal(options.headers["Idempotency-Key"], "fiiviu-held-sct-refund-v2-test-booking-refund");
    const params = new URLSearchParams(options.body);
    assert.equal(params.get("payment_intent"), "pi_syntheticheld123");
    assert.equal(params.get("refund_application_fee"), null);
    return { body: { id: "re_synthetic_refund", status: "succeeded" } };
  }, async calls => {
    const refund = await refundProviderHeldPaymentIntent(env, {
      paymentIntentId: "pi_syntheticheld123",
      idempotencyKey: "test-booking-refund"
    });
    assert.equal(refund.status, "succeeded");
    assert.equal(calls.length, 1);
  });
});

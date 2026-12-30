import test from "node:test";
import assert from "node:assert/strict";
import {
  createMarketplaceRecipientAccount,
  createMarketplaceMerchantAccount,
  createMarketplaceMerchantAccountSession,
  marketplaceMerchantStatus,
  retrieveMarketplaceMerchantAccount,
  createMarketplaceRecipientAccountLink,
  retrieveMarketplaceRecipientAccount,
  marketplaceRecipientStatus
} from "../stripe-connect-v2-direct-charge.js";

test("Accounts v2 recipient creation requests Romanian company recipient transfers and platform responsibilities", async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options, body: JSON.parse(options.body) };
    return new Response(JSON.stringify({ id: "acct_test_v2" }), { status: 200 });
  };
  try {
    const result = await createMarketplaceRecipientAccount({ STRIPE_SECRET_KEY: "sk_test_example" }, {
      recipientRef: "provider-1", recipientKind: "provider", displayName: "Provider SRL",
      email: "provider@example.ro", businessType: "company"
    });
    assert.equal(result.id, "acct_test_v2");
    assert.equal(request.url, "https://api.stripe.com/v2/core/accounts");
    assert.equal(request.options.headers["Stripe-Version"], "2026-12-16.endive");
    assert.equal(request.options.headers["Idempotency-Key"], "fiiviu-connect-v2-provider-provider-1");
    assert.equal(request.body.identity.country, "RO");
    assert.equal(request.body.identity.entity_type, "company");
    assert.equal(request.body.configuration.recipient.capabilities.stripe_balance.stripe_transfers.requested, true);
    assert.equal(request.body.dashboard, "express");
    assert.equal(request.body.defaults.responsibilities.fees_collector, "application");
    assert.equal(request.body.defaults.responsibilities.losses_collector, "application");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Accounts v2 recipient creation supports partner individuals and requires a valid email", async () => {
  const originalFetch = globalThis.fetch;
  let body;
  globalThis.fetch = async (_url, options) => {
    body = JSON.parse(options.body);
    return new Response(JSON.stringify({ id: "acct_test_partner" }), { status: 200 });
  };
  try {
    await createMarketplaceRecipientAccount({ STRIPE_SECRET_KEY: "sk_test_example" }, {
      recipientRef: "partner-1", recipientKind: "partner", displayName: "Partner",
      email: "partner@example.ro", businessType: "individual"
    });
    assert.equal(body.identity.entity_type, "individual");
    await assert.rejects(
      createMarketplaceRecipientAccount({ STRIPE_SECRET_KEY: "sk_test_example" }, {
        recipientRef: "partner-2", recipientKind: "partner", displayName: "Partner",
        email: "", businessType: "individual"
      }),
      error => error.code === "contact_email_required"
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Accounts v2 onboarding links use the v2 account_onboarding use case", async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, body: JSON.parse(options.body) };
    return new Response(JSON.stringify({ url: "https://connect.stripe.test/link", expires_at: "2026-12-28T12:00:00Z" }), { status: 200 });
  };
  try {
    const result = await createMarketplaceRecipientAccountLink(
      { STRIPE_SECRET_KEY: "sk_test_example" }, "acct_test_v2",
      "https://preview.example/provider.html?connect=refresh",
      "https://preview.example/provider.html?connect=return"
    );
    assert.equal(result.url, "https://connect.stripe.test/link");
    assert.equal(request.url, "https://api.stripe.com/v2/core/account_links");
    assert.equal(request.body.account, "acct_test_v2");
    assert.equal(request.body.use_case.type, "account_onboarding");
    assert.equal(request.body.use_case.account_onboarding.refresh_url, "https://preview.example/provider.html?connect=refresh");
    assert.equal(request.body.use_case.account_onboarding.return_url, "https://preview.example/provider.html?connect=return");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Merchant AccountSession enables Stripe-required onboarding, account management and notification banner", async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options, body: new URLSearchParams(options.body) };
    return new Response(JSON.stringify({
      object: "account_session", account: "acct_testmerchant123",
      client_secret: "cuss_test_session_secret", livemode: false
    }), { status: 200 });
  };
  try {
    const session = await createMarketplaceMerchantAccountSession(
      { STRIPE_SECRET_KEY: "sk_test_example" }, "acct_testmerchant123"
    );
    assert.equal(session.client_secret, "cuss_test_session_secret");
    assert.equal(request.url, "https://api.stripe.com/v1/account_sessions");
    assert.equal(request.options.headers["Stripe-Version"], "2026-12-16.endive");
    assert.equal(request.options.headers["Content-Type"], "application/x-www-form-urlencoded");
    assert.equal(request.body.get("account"), "acct_testmerchant123");
    assert.equal(request.body.get("components[account_onboarding][enabled]"), "true");
    assert.equal(request.body.get("components[account_management][enabled]"), "true");
    assert.equal(request.body.get("components[notification_banner][enabled]"), "true");
    await assert.rejects(
      createMarketplaceMerchantAccountSession({ STRIPE_SECRET_KEY: "sk_test_example" }, "not-an-account"),
      error => error.code === "invalid_merchant_account"
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Accounts v2 payout readiness requires both active transfers and payouts capabilities", () => {
  assert.deepEqual(marketplaceRecipientStatus({
    configuration: { recipient: { capabilities: { stripe_balance: {
      stripe_transfers: { status: "active" }, payouts: { status: "active" }
    } } } },
    requirements: { entries: [] }
  }), { transfersActive: true, payoutsActive: true, status: "verified", requirements: { entries: [] } });
  const restricted = marketplaceRecipientStatus({
    configuration: {
      recipient: {
        capabilities: {
          stripe_balance: {
            stripe_transfers: { status: "active" },
            payouts: {
              status: "restricted",
              status_details: [{ code: "requirements_past_due" }]
            }
          }
        }
      }
    }
  });
  assert.equal(restricted.status, "restricted");
  assert.equal(restricted.transfersActive, true);
  assert.equal(restricted.payoutsActive, false);
  const rejected = marketplaceRecipientStatus({
    configuration: {
      recipient: {
        capabilities: {
          stripe_balance: {
            stripe_transfers: { status: "rejected", status_details: [{ code: "rejected_platform_other" }] },
            payouts: { status: "active" }
          }
        }
      }
    }
  });
  assert.equal(rejected.status, "restricted");
  const pending = marketplaceRecipientStatus({
    configuration: {
      recipient: {
        capabilities: {
          stripe_balance: {
            stripe_transfers: { status: "active" },
            payouts: { status: "pending" }
          }
        }
      }
    }
  });
  assert.equal(pending.status, "pending");
  assert.equal(pending.transfersActive, true);
  assert.equal(pending.payoutsActive, false);
});

test("Accounts v2 retrieval requests recipient capability and requirements", async () => {
  const originalFetch = globalThis.fetch;
  let requestUrl;
  globalThis.fetch = async (url, options) => {
    requestUrl = new URL(url);
    assert.equal(options.headers["Stripe-Version"], "2026-12-16.endive");
    return new Response(JSON.stringify({ id: "acct_test_v2" }), { status: 200 });
  };
  try {
    await retrieveMarketplaceRecipientAccount({ STRIPE_SECRET_KEY: "sk_test_example" }, "acct_test_v2");
    assert.equal(requestUrl.pathname, "/v2/core/accounts/acct_test_v2");
    assert.equal(requestUrl.searchParams.get("include[0]"), "configuration.recipient");
    assert.equal(requestUrl.searchParams.get("include[1]"), "requirements");
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("Connect payout execution requires matching Stripe mode and an explicit live payout switch", async () => {
  const { isConnectPayoutExecutionAllowed } = await import("../stripe-connect-v2.js");
  assert.equal(isConnectPayoutExecutionAllowed({ STRIPE_SECRET_KEY: "sk_test_example", STRIPE_MODE: "test" }), true);
  assert.equal(isConnectPayoutExecutionAllowed({ STRIPE_SECRET_KEY: "sk_test_example", STRIPE_MODE: "live" }), false);
  assert.equal(isConnectPayoutExecutionAllowed({ STRIPE_SECRET_KEY: "sk_live_example", STRIPE_MODE: "test", STRIPE_CONNECT_PAYOUTS_ENABLED: "true" }), false);
  assert.equal(isConnectPayoutExecutionAllowed({ STRIPE_SECRET_KEY: "sk_live_example", STRIPE_MODE: "live" }), false);
  assert.equal(isConnectPayoutExecutionAllowed({ STRIPE_SECRET_KEY: "sk_live_example", STRIPE_MODE: "live", STRIPE_CONNECT_PAYOUTS_ENABLED: "false" }), false);
  assert.equal(isConnectPayoutExecutionAllowed({ STRIPE_SECRET_KEY: "sk_live_example", STRIPE_MODE: "live", STRIPE_CONNECT_PAYOUTS_ENABLED: "true" }), true);
  assert.equal(isConnectPayoutExecutionAllowed({ STRIPE_SECRET_KEY: "invalid", STRIPE_MODE: "live", STRIPE_CONNECT_PAYOUTS_ENABLED: "true" }), false);
});


test("Stripe Accounts v2 webhooks can sync live onboarding without enabling live payouts", async () => {
  const { isStripeModeConsistent, isConnectPayoutExecutionAllowed } = await import("../stripe-connect-v2.js");
  const live = { STRIPE_SECRET_KEY: "sk_live_example", STRIPE_MODE: "live" };
  assert.equal(isStripeModeConsistent(live), true);
  assert.equal(isConnectPayoutExecutionAllowed(live), false);
  assert.equal(isConnectPayoutExecutionAllowed({ ...live, STRIPE_CONNECT_PAYOUTS_ENABLED: "true" }), true);
  assert.equal(isStripeModeConsistent({ STRIPE_SECRET_KEY: "sk_test_example", STRIPE_MODE: "live" }), false);
  assert.equal(isStripeModeConsistent({ STRIPE_SECRET_KEY: "sk_live_example", STRIPE_MODE: "test" }), false);
});


test("live FiiViu checkout remains off until its own explicit launch switch is enabled", async () => {
  const { isStripeCheckoutExecutionAllowed } = await import("../stripe-connect-v2.js");
  const live = { STRIPE_SECRET_KEY: "sk_live_example", STRIPE_MODE: "live" };
  assert.equal(isStripeCheckoutExecutionAllowed(live), false);
  assert.equal(isStripeCheckoutExecutionAllowed({ ...live, STRIPE_LIVE_CHECKOUT_ENABLED: "false" }), false);
  assert.equal(isStripeCheckoutExecutionAllowed({ ...live, STRIPE_LIVE_CHECKOUT_ENABLED: "true" }), false);
  assert.equal(isStripeCheckoutExecutionAllowed({ ...live, STRIPE_LIVE_CHECKOUT_ENABLED: "true", STRIPE_CONNECT_PAYOUTS_ENABLED: "true" }), true);
  assert.equal(isStripeCheckoutExecutionAllowed({ STRIPE_SECRET_KEY: "sk_test_example", STRIPE_MODE: "test" }), true);
  assert.equal(isStripeCheckoutExecutionAllowed({ STRIPE_SECRET_KEY: "sk_live_example", STRIPE_MODE: "test", STRIPE_LIVE_CHECKOUT_ENABLED: "true" }), false);
});


test("Accounts v2 webhook accepts every configured recipient synchronization event", async () => {
  const { isSupportedMarketplaceConnectV2Event } = await import("../stripe-webhook.js");
  assert.equal(isSupportedMarketplaceConnectV2Event("v2.core.account[requirements].updated"), true);
  assert.equal(isSupportedMarketplaceConnectV2Event("v2.core.account[configuration.recipient].capability_status_updated"), true);
  assert.equal(isSupportedMarketplaceConnectV2Event("v2.core.account[configuration.recipient].updated"), true);
  assert.equal(isSupportedMarketplaceConnectV2Event("v2.core.account[configuration.merchant].capability_status_updated"), true);
  assert.equal(isSupportedMarketplaceConnectV2Event("v2.core.account[configuration.merchant].updated"), true);
  assert.equal(isSupportedMarketplaceConnectV2Event("v2.core.account.updated"), false);
  assert.equal(isSupportedMarketplaceConnectV2Event("account.updated"), false);
});

test("Provider onboarding creates dual Merchant/Recipient capability for held SCT and assigns Stripe fees to FiiViu", async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options, body: JSON.parse(options.body) };
    return new Response(JSON.stringify({ id: "acct_direct_merchant" }), { status: 200 });
  };
  try {
    const result = await createMarketplaceMerchantAccount({ STRIPE_SECRET_KEY: "sk_test_example" }, {
      providerRef: "provider-direct-1", displayName: "Provider SRL",
      email: "provider@example.ro", businessType: "company"
    });
    assert.equal(result.id, "acct_direct_merchant");
    assert.equal(request.body.configuration.merchant.capabilities.card_payments.requested, true);
    assert.equal(request.body.configuration.recipient.capabilities.stripe_balance.stripe_transfers.requested, true);
    assert.equal(request.body.dashboard, "express");
    assert.equal(request.body.defaults.responsibilities.fees_collector, "application");
    assert.equal(request.body.defaults.responsibilities.losses_collector, "application");
    assert.equal(request.body.metadata.fiiviu_account_role, "sct_settlement_merchant_recipient_v2");
    assert.equal(request.options.headers["Idempotency-Key"], "fiiviu-connect-v2-provider-held-sct-v2-provider-direct-1");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Provider readiness requires active merchant card payments and recipient transfers/payouts", () => {
  const readyAccount = {
    configuration: {
      merchant: { capabilities: { card_payments: { status: "active" } } },
      recipient: { capabilities: { stripe_balance: {
        stripe_transfers: { status: "active" }, payouts: { status: "active" }
      } } }
    },
    requirements: { entries: [] }
  };
  assert.deepEqual(marketplaceMerchantStatus(readyAccount), {
    cardPaymentsActive: true, transfersActive: true, payoutsActive: true,
    status: "verified", requirements: { entries: [] }
  });
  assert.equal(marketplaceMerchantStatus({
    configuration: {
      merchant: { capabilities: { card_payments: { status: "pending" } } },
      recipient: { capabilities: { stripe_balance: {
        stripe_transfers: { status: "active" }, payouts: { status: "active" }
      } } }
    }
  }).status, "pending");
  assert.equal(marketplaceMerchantStatus({
    configuration: {
      merchant: { capabilities: { card_payments: { status: "active" } } },
      recipient: { capabilities: { stripe_balance: {
        stripe_transfers: { status: "restricted", status_details: [{ code: "requirements_past_due" }] },
        payouts: { status: "active" }
      } } }
    }
  }).status, "restricted");
});


test("Accounts v2 Merchant retrieval requests merchant capability and requirements", async () => {
  const originalFetch = globalThis.fetch;
  let requestUrl;
  globalThis.fetch = async (url, options) => {
    requestUrl = new URL(url);
    assert.equal(options.headers["Stripe-Version"], "2026-12-16.endive");
    return new Response(JSON.stringify({ id: "acct_merchant_v2" }), { status: 200 });
  };
  try {
    await retrieveMarketplaceMerchantAccount({ STRIPE_SECRET_KEY: "sk_test_example" }, "acct_merchant_v2");
    assert.equal(requestUrl.pathname, "/v2/core/accounts/acct_merchant_v2");
    assert.equal(requestUrl.searchParams.get("include[0]"), "configuration.merchant");
    assert.equal(requestUrl.searchParams.get("include[1]"), "configuration.recipient");
    assert.equal(requestUrl.searchParams.get("include[2]"), "requirements");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

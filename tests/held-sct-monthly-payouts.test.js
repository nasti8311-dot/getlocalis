import test from "node:test";
import assert from "node:assert/strict";
import { runMonthlyConnectPayouts, resolveMarketplaceDisputePayoutStatus } from "../stripe-webhook.js";

function makeDb({ allocations = [] } = {}) {
  const calls = [];
  const items = new Map();
  let nextItemId = 1;
  const batch = { id: 41 };
  return {
    calls, items,
    prepare(sql) {
      let args = [];
      const query = String(sql).split("\n").join(" ").replaceAll("  ", " ").trim();
      const statement = {
        bind(...values) { args = values; return statement; },
        async run() {
          calls.push({ kind: "run", query, args });
          if (query.startsWith("INSERT OR IGNORE INTO marketplace_payout_items")) {
            const key = String(args[7]);
            if (![...items.values()].some(item => item.idempotency_key === key)) {
              items.set(nextItemId, {
                id: nextItemId++, batch_id: args[0], allocation_id: args[1],
                recipient_kind: args[2], recipient_ref: args[3],
                destination_account_id: args[4], amount_cents: args[5],
                currency: args[6], idempotency_key: key, status: "pending"
              });
            }
          } else if (query.startsWith("UPDATE marketplace_payout_items SET transfer_id=")) {
            const item = [...items.values()].find(value => value.id === args[1]);
            if (item) { item.transfer_id = args[0]; item.status = "transferred"; }
          } else if (query.startsWith("UPDATE marketplace_payout_items SET batch_id=")) {
            const item = [...items.values()].find(value => value.id === args[4]);
            if (item) Object.assign(item, {
              batch_id: args[0], destination_account_id: args[1],
              amount_cents: args[2], currency: args[3], status: "pending"
            });
          }
          return { meta: { changes: 1 } };
        },
        async first() {
          calls.push({ kind: "first", query, args });
          if (query.startsWith("SELECT id FROM marketplace_payout_batches")) return batch;
          if (query.startsWith("SELECT stripe_account_id,onboarding_status,stripe_api_version FROM marketplace_provider_merchants")) {
            return { stripe_account_id: "acct_provider123", onboarding_status: "verified", payouts_enabled: 1, stripe_api_version: "v1" };
          }
          if (query.startsWith("SELECT stripe_account_id,payouts_enabled,onboarding_status,stripe_api_version FROM connect_recipients")) {
            return { stripe_account_id: "acct_affiliate123", payouts_enabled: 1, onboarding_status: "verified", stripe_api_version: "v1" };
          }
          if (query.startsWith("SELECT * FROM marketplace_payout_items WHERE id=?")) {
            return [...items.values()].find(item => item.id === args[0]) || null;
          }
          if (query.startsWith("SELECT * FROM marketplace_payout_items")) {
            return [...items.values()].find(item => item.allocation_id === args[0] && item.recipient_kind === args[1]) || null;
          }
          if (query.startsWith("SELECT COALESCE(SUM(amount_cents-COALESCE(reversed_amount_cents,0)),0) AS total FROM marketplace_payout_items")) {
            return { total: [...items.values()].filter(item => item.batch_id === args[0] && ["transferred","reversed"].includes(item.status)).reduce((sum,item) => sum + item.amount_cents, 0) };
          }
          return null;
        },
        async all() {
          calls.push({ kind: "all", query, args });
          if (query.includes("FROM marketplace_payment_allocations")) return { results: allocations };
          return { results: [] };
        }
      };
      return statement;
    }
  };
}

function accountFetch(calls) {
  return async (url, options = {}) => {
    const target = new URL(url);
    calls.push({ requestUrl: String(url), method: options.method || "GET" });
    if (target.pathname.startsWith("/v2/core/accounts/acct_provider123")) {
      return new Response(JSON.stringify({ configuration: {
        merchant: { capabilities: { card_payments: { status: "active" } } },
        recipient: { capabilities: { stripe_balance: {
          stripe_transfers: { status: "active" }, payouts: { status: "active" }
        } } }
      }, requirements: { entries: [] } }), { status: 200 });
    }
    if (target.pathname.startsWith("/v2/core/accounts/acct_affiliate123")) {
      return new Response(JSON.stringify({ configuration: {
        recipient: { capabilities: { stripe_balance: {
          stripe_transfers: { status: "active" }, payouts: { status: "active" }
        } } }
      }, requirements: { entries: [] } }), { status: 200 });
    }
    if (target.pathname === "/v1/transfers" && options.method === "POST") {
      const params = new URLSearchParams(options.body);
      calls.push({ url: target.pathname, params, headers: options.headers });
      return new Response(JSON.stringify({ id: "tr_synthetic_" + calls.length }), { status: 200 });
    }
    throw new Error("Unexpected synthetic Stripe request: " + target.pathname);
  };
}

test("held SCT monthly payout transfers the snapshotted 80/5 gross shares only after completion", async () => {
  const allocation = {
    id: 9, booking_id: "FV-ABCDEF123456", payment_intent_id: "pi_sct_held_test",
    charge_id: "ch_sct_held_test", currency: "eur", gross_amount_cents: 10000,
    provider_ref: "PROVIDER_TEST", provider_connect_account_id: "acct_provider123",
    provider_amount_cents: 8000, partner_ref: "AFFILIATE_TEST",
    partner_connect_account_id: "acct_affiliate123", partner_amount_cents: 500,
    fiiviu_amount_cents: 1500, refund_amount_cents: 0,
    provider_refund_cents: 0, partner_refund_cents: 0,
    payment_model: "connect_sct_held_v2", completion_status: "completed",
    dispute_status: "none", payout_status: "eligible", booking_date: "2026-11-10"
  };
  const db = makeDb({ allocations: [allocation] });
  const originalFetch = globalThis.fetch;
  const stripeCalls = [];
  globalThis.fetch = accountFetch(stripeCalls);
  try {
    const result = await runMonthlyConnectPayouts({
      DB: db, STRIPE_SECRET_KEY: "sk_test_fiiviu_synthetic", STRIPE_MODE: "test"
    }, new Date("2026-12-30T12:00:00Z"));
    assert.equal(result.processed, 2, JSON.stringify({ result, calls: db.calls, stripeCalls }));
    assert.equal(result.transferred, 2);
    assert.equal(result.failed, 0);
    assert.equal(result.skipped, 0);
    const transfers = stripeCalls.filter(call => call.url === "/v1/transfers");
    assert.equal(transfers.length, 2);
    const byRecipient = transfers.map(call => ({
      destination: call.params.get("destination"),
      amount: Number(call.params.get("amount")),
      sourceTransaction: call.params.get("source_transaction"),
      model: call.params.get("metadata[payment_model]"),
      group: call.params.get("metadata[booking_id]"),
      idempotencyKey: call.headers["Idempotency-Key"]
    })).sort((a,b) => a.amount-b.amount);
    assert.deepEqual(byRecipient, [
      { destination: "acct_affiliate123", amount: 500, sourceTransaction: "ch_sct_held_test",
        model: "connect_sct_held_v2", group: "FV-ABCDEF123456",
        idempotencyKey: "fiiviu-connect-partner-pi_sct_held_test" },
      { destination: "acct_provider123", amount: 8000, sourceTransaction: "ch_sct_held_test",
        model: "connect_sct_held_v2", group: "FV-ABCDEF123456",
        idempotencyKey: "fiiviu-connect-provider-pi_sct_held_test" }
    ]);
    assert.equal(result.total_amount_cents, 8500);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("held SCT monthly payout query excludes pending, disputed and future bookings", async () => {
  const db = makeDb({ allocations: [] });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("No Stripe call is expected for an empty eligible set"); };
  try {
    const result = await runMonthlyConnectPayouts({
      DB: db, STRIPE_SECRET_KEY: "sk_test_fiiviu_synthetic", STRIPE_MODE: "test"
    }, new Date("2026-12-30T12:00:00Z"));
    const selection = db.calls.find(call => call.kind === "all" && call.query.includes("marketplace_payment_allocations"));
    assert.ok(selection);
    assert.match(selection.query, /completion_status='completed'/);
    assert.ok(selection.query.includes("dispute_status IN ('none','won')"));
    assert.ok(selection.query.includes("payout_status IN ('eligible','partially_transferred')"));
    assert.ok(selection.query.includes("booking_date<=?"));
    assert.equal(result.processed, 0);
    assert.equal(result.transferred, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("lost SCT dispute after a completed transfer requires manual reconciliation", () => {
  assert.equal(resolveMarketplaceDisputePayoutStatus({
    disputeStatus: "lost", completionStatus: "completed", refundAmountCents: 0,
    grossAmountCents: 10000, hasTransferredItems: true
  }), "reconciliation_required");
  assert.equal(resolveMarketplaceDisputePayoutStatus({
    disputeStatus: "lost", completionStatus: "completed", refundAmountCents: 0,
    grossAmountCents: 10000, hasTransferredItems: false
  }), "held");
  assert.equal(resolveMarketplaceDisputePayoutStatus({
    disputeStatus: "won", completionStatus: "completed", refundAmountCents: 0,
    grossAmountCents: 10000, hasTransferredItems: true
  }), "eligible");
  assert.equal(resolveMarketplaceDisputePayoutStatus({
    disputeStatus: "open", completionStatus: "completed", refundAmountCents: 0,
    grossAmountCents: 10000, hasTransferredItems: true
  }), "held");
});

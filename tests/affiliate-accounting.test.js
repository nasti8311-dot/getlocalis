import { getPartnerStats } from "../worker.js";
import test from "node:test";
import assert from "node:assert/strict";

const jsonResponse = (body) => new Response(JSON.stringify(body), {
  status: 200,
  headers: { "Content-Type": "application/json" }
});

test("affiliate commission remains separated by EUR and RON and follows Stripe refunds", async () => {
  const originalFetch = globalThis.fetch;
  const payments = [
    {
      id: "pi_test_eur_refunded",
      status: "succeeded",
      currency: "eur",
      amount: 2000,
      amount_received: 2000,
      created: 1793520000,
      metadata: {
        partner_ref: "SYNTHETIC",
        booking_id: "FV-SYNTHETIC-EUR",
        total_amount_cents: "10000",
        booking_date: "2026-11-01",
        booking_time: "12:00",
        guests: "1"
      }
    },
    {
      id: "pi_test_ron",
      status: "succeeded",
      currency: "ron",
      amount: 10000,
      amount_received: 10000,
      created: 1793520100,
      metadata: {
        partner_ref: "SYNTHETIC",
        booking_id: "FV-SYNTHETIC-RON",
        total_amount_cents: "50000",
        booking_date: "2026-11-01",
        booking_time: "12:00",
        guests: "1"
      }
    }
  ];

  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname === "/v1/payment_intents/search") {
      return jsonResponse({ data: payments, next_page: null });
    }
    if (url.pathname === "/v1/refunds") {
      const refunded = url.searchParams.get("payment_intent") === "pi_test_eur_refunded";
      return jsonResponse({
        data: refunded ? [{ id: "re_test_full", status: "succeeded", amount: 2000 }] : [],
        has_more: false
      });
    }
    throw new Error("Unexpected Stripe test request: " + url.pathname);
  };

  try {
    const stats = await getPartnerStats({
      STRIPE_SECRET_KEY: "sk_test_synthetic",
      PARTNER_COMMISSION_HOLD_DAYS: "14"
    }, "SYNTHETIC");

    assert.deepEqual(Object.keys(stats.totalsByCurrency).sort(), ["EUR", "RON"]);
    assert.equal(stats.totalsByCurrency.EUR.revenueCents, 0);
    assert.equal(stats.totalsByCurrency.EUR.commissionCents, 0);
    assert.equal(stats.totalsByCurrency.RON.revenueCents, 50000);
    assert.equal(stats.totalsByCurrency.RON.commissionCents, 2500);
    assert.equal(stats.totalsByCurrency.RON.availableCommissionCents, 2500);
    assert.equal(stats.totalsByCurrency.RON.openCommissionCents, 2500);
    assert.equal(stats.bookings, 2);
    assert.equal(stats.mixedCurrency, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("affiliate commission stays pending for an ambiguous Bucharest autumn time", async () => {
  const originalFetch = globalThis.fetch;
  const payment = {
    id: "pi_test_ambiguous_time",
    status: "succeeded",
    currency: "ron",
    amount: 2000,
    amount_received: 2000,
    created: 1793520200,
    metadata: {
      partner_ref: "SYNTHETIC",
      booking_id: "FV-SYNTHETIC-DST",
      total_amount_cents: "10000",
      booking_date: "2026-10-25",
      booking_time: "03:30",
      guests: "1"
    }
  };

  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname === "/v1/payment_intents/search") {
      return jsonResponse({ data: [payment], next_page: null });
    }
    if (url.pathname === "/v1/refunds") {
      return jsonResponse({ data: [], has_more: false });
    }
    throw new Error("Unexpected Stripe test request: " + url.pathname);
  };

  try {
    const stats = await getPartnerStats({
      STRIPE_SECRET_KEY: "sk_test_synthetic",
      PARTNER_COMMISSION_HOLD_DAYS: "14"
    }, "SYNTHETIC");

    assert.equal(stats.totalsByCurrency.RON.commissionCents, 500);
    assert.equal(stats.totalsByCurrency.RON.availableCommissionCents, 0);
    assert.equal(stats.totalsByCurrency.RON.pendingCommissionCents, 500);
    assert.equal(stats.bookingDetails[0].commissionStatus, "pending");
    assert.equal(stats.bookingDetails[0].commissionAvailableAt, null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

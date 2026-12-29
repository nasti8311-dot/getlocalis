import test from "node:test";
import assert from "node:assert/strict";
import {
  isDemoConnectSimulationEnabled, demoRecipientAccountId, isDemoRecipientAccountId,
  createDemoTransfer, createDemoTransferReversal
} from "../demo-connect-simulator.js";

const previewEnv = {
  DEMO_MODE: "true", STRIPE_MODE: "test", STRIPE_SECRET_KEY: "sk_test_only",
  PUBLIC_APP_URL: "https://getlocalis-preview.nasti8311.workers.dev"
};

test("demo mode requires an explicit flag, test Stripe key and exact isolated preview hostname", () => {
  assert.equal(isDemoConnectSimulationEnabled(previewEnv), true);
  assert.equal(isDemoConnectSimulationEnabled({ ...previewEnv, DEMO_MODE: "false" }), false);
  assert.equal(isDemoConnectSimulationEnabled({ ...previewEnv, STRIPE_MODE: "live" }), false);
  assert.equal(isDemoConnectSimulationEnabled({ ...previewEnv, STRIPE_SECRET_KEY: "sk_live_only" }), false);
  assert.equal(isDemoConnectSimulationEnabled({ ...previewEnv, PUBLIC_APP_URL: "https://fiiviu.ro" }), false);
  assert.equal(isDemoConnectSimulationEnabled({ ...previewEnv, PUBLIC_APP_URL: "https://another-account.workers.dev" }), false);
});

test("demo recipient IDs are synthetic, deterministic and type-separated", () => {
  const provider = demoRecipientAccountId("provider", "QA-PROVIDER");
  const partner = demoRecipientAccountId("partner", "QA-PARTNER");
  assert.match(provider, /^demo_provider_[a-f0-9]{8}$/);
  assert.match(partner, /^demo_partner_[a-f0-9]{8}$/);
  assert.equal(provider, demoRecipientAccountId("provider", "QA-PROVIDER"));
  assert.notEqual(provider, partner);
  assert.equal(isDemoRecipientAccountId(provider), true);
  assert.equal(isDemoRecipientAccountId("acct_real_or_test"), false);
});

test("demo transfer is deterministic and never performs a network request", () => {
  const destination = demoRecipientAccountId("partner", "QA-PARTNER");
  const first = createDemoTransfer(previewEnv, {
    amountCents: 125, currency: "EUR", destination, idempotencyKey: "booking-1-partner"
  });
  const second = createDemoTransfer(previewEnv, {
    amountCents: 125, currency: "eur", destination, idempotencyKey: "booking-1-partner"
  });
  assert.equal(first.id, second.id);
  assert.equal(first.amount, 125);
  assert.equal(first.currency, "eur");
  assert.equal(first.simulated, true);
  assert.throws(() => createDemoTransfer({ ...previewEnv, PUBLIC_APP_URL: "https://fiiviu.ro" }, {
    amountCents: 125, currency: "eur", destination, idempotencyKey: "x"
  }), /disabled outside the isolated test preview/);
  assert.throws(() => createDemoTransfer(previewEnv, {
    amountCents: 125, currency: "eur", destination: "acct_test_real", idempotencyKey: "x"
  }), /synthetic demo recipient/);
});

test("demo reversals accept only demo transfer IDs", () => {
  const transfer = createDemoTransfer(previewEnv, {
    amountCents: 2000, currency: "eur", destination: demoRecipientAccountId("provider", "QA"),
    idempotencyKey: "booking-2-provider"
  });
  const reversal = createDemoTransferReversal(previewEnv, {
    transferId: transfer.id, amountCents: 500, idempotencyKey: "refund-2-provider-500"
  });
  assert.equal(reversal.transfer, transfer.id);
  assert.equal(reversal.amount, 500);
  assert.equal(reversal.simulated, true);
  assert.throws(() => createDemoTransferReversal(previewEnv, {
    transferId: "tr_real_stripe", amountCents: 500, idempotencyKey: "bad"
  }), /Only simulated demo transfers/);
});

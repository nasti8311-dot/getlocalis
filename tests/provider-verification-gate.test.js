import marketplaceWorker from "../marketplace-entry.js";
import test from "node:test";
import assert from "node:assert/strict";

const experienceColumns = [
  "experience_id","provider_connect_account_id","provider_name","capacity","title","description",
  "category","image_url","gallery_urls","available_times","price_cents","currency",
  "meeting_point_name","meeting_address","meeting_city","meeting_country","meeting_instructions",
  "arrival_minutes_before","meeting_latitude","meeting_longitude","status","title_en","title_ro",
  "description_en","description_ro","meeting_point_name_en","meeting_point_name_ro",
  "meeting_instructions_en","meeting_instructions_ro","updated_at"
];
const offerColumns = [
  "provider_ref","title","description","price_cents","currency","available_times","availability_rules",
  "meeting_point_name","meeting_address","meeting_city","meeting_country","meeting_instructions",
  "arrival_minutes_before","title_en","title_ro","description_en","description_ro",
  "meeting_point_name_en","meeting_point_name_ro","meeting_instructions_en","meeting_instructions_ro",
  "image_url","gallery_urls","category","active","duration","guide_language","capacity",
  "pay_on_site_cash","pay_on_site_card"
];
const holdColumns = ["booking_id","offer_id","booking_date","booking_time","guests","expires_at","created_at"];

test("public catalog SQL only selects offers from verified providers", async () => {
  const providerQueries = [];
  const db = {
    prepare(sql) {
      return {
        bind() { return this; },
        async all() {
          if (sql === "PRAGMA table_info(experiences)") return { results: experienceColumns.map(name => ({ name })) };
          if (sql === "PRAGMA table_info(offers)") return { results: offerColumns.map(name => ({ name })) };
          if (sql.includes("FROM experiences e INNER JOIN providers")) {
            providerQueries.push(sql);
            return { results: [] };
          }
          if (sql.includes("FROM offers o INNER JOIN providers")) {
            providerQueries.push(sql);
            return { results: [] };
          }
          return { results: [] };
        }
      };
    }
  };

  const response = await marketplaceWorker.fetch(
    new Request("https://preview.example/api/offers"),
    { DB: db },
    { waitUntil() {} }
  );
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).offers, []);
  assert.equal(providerQueries.length, 2);
  for (const sql of providerQueries) {
    assert.match(sql, /p\.verification_status\s*=\s*'verified'/);
  }
});

test("checkout rejects an active but unverified provider before creating a PaymentIntent", async () => {
  const providerQueries = [];
  const db = {
    prepare(sql) {
      let values = [];
      const statement = {
        bind(...args) { values = args; return statement; },
        async all() {
          if (sql === "PRAGMA table_info(experiences)") return { results: experienceColumns.map(name => ({ name })) };
          if (sql === "PRAGMA table_info(offers)") return { results: offerColumns.map(name => ({ name })) };
          if (sql === "PRAGMA table_info(booking_capacity_holds)") return { results: holdColumns.map(name => ({ name })) };
          return { results: [] };
        },
        async first() {
          if (sql.includes("FROM offers WHERE id=?")) {
            return {
              id: 1,
              provider_ref: "SYNTHETIC-UNVERIFIED",
              title: "Synthetic preview offer",
              price_cents: 2500,
              currency: "eur",
              active: 1
            };
          }
          if (sql.includes("FROM providers")) {
            providerQueries.push(sql);
            return null;
          }
          return null;
        }
      };
      return statement;
    }
  };

  const response = await marketplaceWorker.fetch(
    new Request("https://preview.example/api/create-payment-intent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ offerId: "1", customerTermsAccepted: true, customerTermsVersion: "2026-12-30", platformServiceImmediatePerformanceRequested: true, platformServiceWithdrawalAcknowledged: true, platformServiceConsentAt: "2026-12-30T20:00:00.000Z" })
    }),
    { DB: db },
    { waitUntil() {} }
  );
  assert.equal(response.status, 409);
  assert.match((await response.json()).error, /provider is not currently active/i);
  assert.equal(providerQueries.length, 2);
  for (const sql of providerQueries) assert.match(sql, /verification_status\s*=\s*'verified'/);
});

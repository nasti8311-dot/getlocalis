import test from "node:test";
import assert from "node:assert/strict";
import {
  bucharestLocalDateTimeToUtc,
  calculateDirectChargeShares,
  FREE_CANCELLATION_WINDOW_MS,
  isWithinFreeCancellationWindow
} from "../marketplace-direct-charges.js";

test("direct booking allocates 80% to provider and 20% to FiiViu", () => {
  assert.deepEqual(calculateDirectChargeShares(10000), {
    total: 10000, provider: 8000, fiiviu: 2000, affiliate: 0
  });
});

test("affiliate booking allocates 80% provider, 15% FiiViu and 5% affiliate", () => {
  assert.deepEqual(calculateDirectChargeShares(10000, true), {
    total: 10000, provider: 8000, fiiviu: 1500, affiliate: 500
  });
});

test("odd cent amounts balance exactly without losing cents", () => {
  const shares = calculateDirectChargeShares(101, true);
  assert.equal(shares.provider + shares.fiiviu + shares.affiliate, 101);
  assert.deepEqual(shares, { total: 101, provider: 81, fiiviu: 15, affiliate: 5 });
});

test("rejects unsafe, fractional and too-small amounts", () => {
  for (const amount of [49, 50.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => calculateDirectChargeShares(amount));
  }
});

test("full refund is eligible one millisecond before and exactly at the 24-hour cutoff", () => {
  const start = Date.UTC(2027, 0, 10, 15, 0, 0);
  const cutoff = start - FREE_CANCELLATION_WINDOW_MS;
  assert.equal(isWithinFreeCancellationWindow(start, cutoff - 1), true);
  assert.equal(isWithinFreeCancellationWindow(start, cutoff), true);
});

test("full refund is no longer automatically eligible one millisecond after cutoff", () => {
  const start = Date.UTC(2027, 0, 10, 15, 0, 0);
  const cutoff = start - FREE_CANCELLATION_WINDOW_MS;
  assert.equal(isWithinFreeCancellationWindow(start, cutoff + 1), false);
});

test("cancellation helper rejects invalid timestamps", () => {
  assert.throws(() => isWithinFreeCancellationWindow("not-a-time", 1));
  assert.throws(() => isWithinFreeCancellationWindow(1, -1));
});

test("Bucharest local booking times convert correctly in winter and summer", () => {
  assert.equal(bucharestLocalDateTimeToUtc("2027-01-10", "10:00").toISOString(), "2027-01-10T08:00:00.000Z");
  assert.equal(bucharestLocalDateTimeToUtc("2027-07-10", "10:00").toISOString(), "2027-07-10T07:00:00.000Z");
});

test("Bucharest spring DST gap is rejected instead of shifting the booking", () => {
  assert.equal(bucharestLocalDateTimeToUtc("2027-03-28", "03:30"), null);
});

test("Bucharest autumn repeated hour is rejected as ambiguous", () => {
  assert.equal(bucharestLocalDateTimeToUtc("2027-10-31", "03:30"), null);
});

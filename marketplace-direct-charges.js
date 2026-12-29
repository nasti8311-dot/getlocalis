/**
 * Pure helpers for the proposed FiiViu direct-charge payment model.
 * These helpers do not call Stripe and do not move money.
 */
export const FREE_CANCELLATION_WINDOW_MS = 24 * 60 * 60 * 1000;

export function calculateDirectChargeShares(totalAmountCents, hasAffiliate = false) {
  const total = Number(totalAmountCents);
  if (!Number.isSafeInteger(total) || total < 50) {
    throw new Error("Invalid marketplace amount");
  }

  // Allocate integer cents deterministically. FiiViu receives the remainder so
  // the three allocations always equal the exact gross booking amount.
  const provider = Math.round(total * 0.80);
  const affiliate = hasAffiliate ? Math.round(total * 0.05) : 0;
  const fiiviu = total - provider - affiliate;

  if (
    provider < 0 ||
    affiliate < 0 ||
    fiiviu < 0 ||
    provider + affiliate + fiiviu !== total
  ) {
    throw new Error("Invalid direct-charge allocation");
  }

  return { total, provider, fiiviu, affiliate };
}

/**
 * The caller must convert the booked local date/time (Europe/Bucharest) to an
 * unambiguous UTC epoch before calling this function. At the exact cutoff,
 * full cancellation remains eligible.
 */
export function isWithinFreeCancellationWindow(experienceStartAtMs, nowMs = Date.now()) {
  const start = Number(experienceStartAtMs);
  const now = Number(nowMs);
  if (!Number.isSafeInteger(start) || start <= 0 || !Number.isSafeInteger(now) || now < 0) {
    throw new Error("Invalid cancellation timestamp");
  }
  return now <= start - FREE_CANCELLATION_WINDOW_MS;
}

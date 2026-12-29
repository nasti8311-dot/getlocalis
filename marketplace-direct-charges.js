/**
 * Pure helpers for the proposed FiiViu direct-charge payment model.
 * These helpers do not call Stripe and do not move money.
 */
/**
 * Convert a Bucharest wall-clock date/time to UTC. Reject nonexistent local
 * times during the spring DST jump instead of silently shifting the booking.
 * During the autumn repeated hour, the offset sampled at the nominal UTC guess
 * deterministically selects one of the two valid instants.
 */
export function bucharestLocalDateTimeToUtc(dateValue, timeValue) {
  const date = String(dateValue || "").trim();
  const time = String(timeValue || "").trim();
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(date) || !/^([01]\\d|2[0-3]):[0-5]\\d$/.test(time)) return null;
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const checkDate = new Date(guess);
  if (checkDate.getUTCFullYear() !== year || checkDate.getUTCMonth() + 1 !== month || checkDate.getUTCDate() !== day) return null;
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Bucharest", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
  });
  const parts = Object.fromEntries(formatter.formatToParts(new Date(guess)).map(part => [part.type, part.value]));
  const offset = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day),
    Number(parts.hour), Number(parts.minute), Number(parts.second)) - guess;
  const result = new Date(guess - offset);
  const local = Object.fromEntries(formatter.formatToParts(result).map(part => [part.type, part.value]));
  if (Number(local.year) !== year || Number(local.month) !== month || Number(local.day) !== day ||
      Number(local.hour) !== hour || Number(local.minute) !== minute) return null;
  return result;
}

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

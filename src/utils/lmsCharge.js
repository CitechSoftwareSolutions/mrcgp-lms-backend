/**
 * The LMS charge: a fixed USD amount added to each online registration, by course length
 * (or one flat amount for one-day events), converted to the payment currency.
 *
 * Nothing here reads the database, so the rules can be tested on their own.
 */
const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

/** USD charge for a course of this many weeks: the first tier long enough to hold it */
function courseChargeUsd(settings, durationWeeks) {
  const weeks = Number(durationWeeks);
  const tier = settings.courseTiers.find((t) => t.maxWeeks === null || weeks <= t.maxWeeks);
  return tier ? Number(tier.chargeUsd) : 0;
}

/**
 * The charge columns to store on a registration or booking.
 * No charge on free places, while switched off, or until an exchange rate is set.
 * @param {object|null} settings
 * @param {{ chargeUsd: number, fee: number|string, currencyCode: string }} params
 */
function chargeFields(settings, { chargeUsd, fee, currencyCode }) {
  const none = { lmsChargeUsd: null, lmsChargeRate: null, lmsChargeAmount: 0 };
  if (!settings?.isEnabled || !(Number(fee) > 0) || !(chargeUsd > 0)) return none;

  const currency = String(currencyCode || "").toUpperCase();
  const rate = currency === "USD" ? 1 : currency === "LKR" ? Number(settings.usdToLkrRate) : 0;
  if (!(rate > 0)) return none;
  return { lmsChargeUsd: round2(chargeUsd), lmsChargeRate: rate, lmsChargeAmount: round2(chargeUsd * rate) };
}

/** What candidates are shown, from stored columns; null when there is no charge */
function chargeView(row) {
  const amount = Number(row?.lmsChargeAmount || 0);
  if (!(amount > 0)) return null;
  return { usd: Number(row.lmsChargeUsd), rate: Number(row.lmsChargeRate), amount };
}

/** The full amount the candidate pays: the institute's fee plus the LMS charge */
function totalPayable(row) {
  return round2(Number(row.amount) + Number(row.lmsChargeAmount || 0));
}

module.exports = { round2, courseChargeUsd, chargeFields, chargeView, totalPayable };

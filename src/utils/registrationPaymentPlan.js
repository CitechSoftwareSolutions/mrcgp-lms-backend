const { BadRequestError } = require("./errors");

/**
 * Turns the "Payment Plan & Structure" section of the Add Student form into the
 * rows to store: a plan name and one installment per payment, each with a due date.
 *
 * The registration endpoint is reachable without signing in, so nothing here trusts the
 * browser: the amounts are checked against the course fee held in the database.
 */

const MAX_INSTALLMENTS = 24;
const MAX_YEARS_AHEAD = 5;
const DEADLINE_PRESET_DAYS = { "7_DAYS": 7, "14_DAYS": 14, "30_DAYS": 30 };
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T/;
const MONEY = /^\d+(\.\d{1,2})?$/;

const FULL_PAYMENT_PLAN_NAME = "Full Payment";

const toCents = (value) => Math.round(Number(value) * 100);

function formatMoney(cents) {
  return (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** A "YYYY-MM-DD" date means that calendar day; anything else must be a full ISO date-time */
function parseDate(value, label) {
  if (typeof value !== "string") throw new BadRequestError(`${label} is required`);
  const text = value.trim();

  let date = null;
  if (DATE_ONLY.test(text)) {
    date = new Date(`${text}T00:00:00.000Z`);
    // 2026-02-31 must not quietly become 3 March
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) date = null;
  } else if (DATE_TIME.test(text)) {
    date = new Date(text);
    if (Number.isNaN(date.getTime())) date = null;
  }
  if (!date) throw new BadRequestError(`${label} is not a valid date. Use YYYY-MM-DD`);
  return date;
}

function ensureNotTooFarAhead(date, label, now) {
  const limit = new Date(now);
  limit.setUTCFullYear(limit.getUTCFullYear() + MAX_YEARS_AHEAD);
  if (date.getTime() > limit.getTime()) {
    throw new BadRequestError(`${label} is more than ${MAX_YEARS_AHEAD} years away. Check the year`);
  }
}

function parseAmountCents(value, label) {
  let cents = null;
  if (typeof value === "number") {
    if (Number.isFinite(value) && Math.abs(value * 100 - Math.round(value * 100)) < 1e-6) cents = Math.round(value * 100);
  } else if (typeof value === "string" && MONEY.test(value.trim())) {
    cents = toCents(value.trim());
  }
  if (cents === null) throw new BadRequestError(`${label} must be an amount with at most 2 decimal places`);
  if (cents <= 0) throw new BadRequestError(`${label} must be greater than zero`);
  return cents;
}

function planForFullPayment(paymentPlan, priceCents, now) {
  const deadline = typeof paymentPlan.deadline === "string" ? paymentPlan.deadline.trim() : "";
  if (!deadline || deadline === "CUSTOM") {
    throw new BadRequestError("Choose a payment deadline (enter the date for a custom deadline)");
  }

  let dueDate;
  if (Object.prototype.hasOwnProperty.call(DEADLINE_PRESET_DAYS, deadline)) {
    dueDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    dueDate.setUTCDate(dueDate.getUTCDate() + DEADLINE_PRESET_DAYS[deadline]);
  } else {
    dueDate = parseDate(deadline, "The payment deadline");
    ensureNotTooFarAhead(dueDate, "The payment deadline", now);
  }

  return {
    planName: FULL_PAYMENT_PLAN_NAME,
    totalAmount: priceCents / 100,
    installments: [{ installmentNo: 1, dueDate, amountDue: priceCents / 100 }],
  };
}

function planForInstallments(paymentPlan, priceCents, now) {
  const rows = paymentPlan.installments;
  if (!Array.isArray(rows) || rows.length === 0) throw new BadRequestError("Add at least one installment");
  if (rows.length > MAX_INSTALLMENTS) throw new BadRequestError(`A plan can have at most ${MAX_INSTALLMENTS} installments`);

  const parsed = rows.map((row, index) => {
    if (!row || typeof row !== "object") throw new BadRequestError(`Installment ${index + 1} is invalid`);
    const dueDate = parseDate(row.dueDate, `The due date of installment ${index + 1}`);
    ensureNotTooFarAhead(dueDate, `The due date of installment ${index + 1}`, now);
    return {
      index,
      dueDate,
      cents: parseAmountCents(row.amount, `The amount of installment ${index + 1}`),
    };
  });

  const totalCents = parsed.reduce((sum, row) => sum + row.cents, 0);
  if (totalCents !== priceCents) {
    throw new BadRequestError(
      `The installments add up to ${formatMoney(totalCents)} but the course fee is ${formatMoney(priceCents)}`
    );
  }

  // Numbered by due date, so "Installment 1" is always the first one to pay
  parsed.sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime() || a.index - b.index);

  return {
    planName: parsed.length === 1 ? "1 Installment" : `${parsed.length} Installments`,
    totalAmount: priceCents / 100,
    installments: parsed.map((row, i) => ({
      installmentNo: i + 1,
      dueDate: row.dueDate,
      amountDue: row.cents / 100,
    })),
  };
}

/**
 * @param {object|null|undefined} paymentPlan the form's payment plan section
 * @param {number|string|{toString(): string}} coursePrice the course fee from the database
 * @param {Date} [now]
 * @returns {{ planName: string, totalAmount: number, installments: Array<{ installmentNo: number, dueDate: Date, amountDue: number }> } | null}
 *   null when nothing needs billing (no plan given, or a free course)
 * @throws {BadRequestError} when the plan cannot be trusted or does not match the fee
 */
function buildRegistrationPlan(paymentPlan, coursePrice, now = new Date()) {
  if (paymentPlan === undefined || paymentPlan === null) return null;
  if (typeof paymentPlan !== "object" || Array.isArray(paymentPlan)) {
    throw new BadRequestError("paymentPlan must be an object");
  }

  const priceCents = toCents(coursePrice);
  if (!Number.isFinite(priceCents) || priceCents <= 0) return null;

  if (paymentPlan.type === "FULL") return planForFullPayment(paymentPlan, priceCents, now);
  if (paymentPlan.type === "INSTALLMENTS") return planForInstallments(paymentPlan, priceCents, now);
  throw new BadRequestError('paymentPlan.type must be "FULL" or "INSTALLMENTS"');
}

module.exports = { buildRegistrationPlan, MAX_INSTALLMENTS, FULL_PAYMENT_PLAN_NAME };

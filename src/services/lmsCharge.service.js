const prisma = require("../config/db");
const { BadRequestError } = require("../utils/errors");
const { courseChargeUsd, chargeFields, chargeView, round2 } = require("../utils/lmsCharge");

const MAX_CHARGE_USD = 1000;
const MAX_TIERS = 12;

function shape(row) {
  return {
    isEnabled: row.isEnabled,
    usdToLkrRate: row.usdToLkrRate === null ? null : Number(row.usdToLkrRate),
    eventChargeUsd: Number(row.eventChargeUsd),
    courseTiers: row.courseTiers,
    updatedAt: row.createdAt,
  };
}

/** The settings in force, or null when none were ever saved */
async function getSettings() {
  const row = await prisma.lmsChargeSetting.findFirst({ orderBy: { settingId: "desc" } });
  return row ? shape(row) : null;
}

function parseUsd(value, label) {
  const n = typeof value === "string" && value.trim() === "" ? NaN : Number(value);
  if (value === null || !Number.isFinite(n) || n < 0 || n > MAX_CHARGE_USD) {
    throw new BadRequestError(`${label} must be between 0 and ${MAX_CHARGE_USD} US dollars`);
  }
  return round2(n);
}

function parseTiers(value) {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_TIERS) {
    throw new BadRequestError(`Add between 1 and ${MAX_TIERS} course lengths`);
  }
  let previous = 0;
  return value.map((tier, index) => {
    const isLast = index === value.length - 1;
    const chargeUsd = parseUsd(tier?.chargeUsd, `The charge in row ${index + 1}`);
    if (isLast) {
      if (tier?.maxWeeks !== null) throw new BadRequestError("The last row must cover every longer course");
      return { maxWeeks: null, chargeUsd };
    }
    const maxWeeks = Number(tier?.maxWeeks);
    if (!Number.isInteger(maxWeeks) || maxWeeks <= previous) {
      throw new BadRequestError(`Row ${index + 1}: weeks must be a whole number, longer than the row above`);
    }
    previous = maxWeeks;
    return { maxWeeks, chargeUsd };
  });
}

async function saveSettings(body = {}, userId) {
  const rate = Number(body.usdToLkrRate);
  // Wide enough for any real rate; catches a rate typed upside down (0.003) or without its decimal point
  if (!Number.isFinite(rate) || rate < 50 || rate > 5000) {
    throw new BadRequestError("Enter how many rupees one US dollar is worth (between 50 and 5000)");
  }
  if (typeof body.isEnabled !== "boolean") throw new BadRequestError("isEnabled must be true or false");
  const row = await prisma.lmsChargeSetting.create({
    data: {
      isEnabled: body.isEnabled,
      usdToLkrRate: Math.round(rate * 10000) / 10000,
      eventChargeUsd: parseUsd(body.eventChargeUsd, "The one-day event charge"),
      courseTiers: parseTiers(body.courseTiers),
      updatedBy: userId,
    },
  });
  return shape(row);
}

/** Charge columns for a course registration */
async function forCourse({ durationWeeks, fee, currencyCode }) {
  const settings = await getSettings();
  if (!settings) return chargeFields(null, { chargeUsd: 0, fee, currencyCode });
  return chargeFields(settings, { chargeUsd: courseChargeUsd(settings, durationWeeks), fee, currencyCode });
}

/** Charge columns for a workshop or mock exam booking */
async function forEvent({ fee, currencyCode }) {
  const settings = await getSettings();
  return chargeFields(settings, { chargeUsd: settings?.eventChargeUsd ?? 0, fee, currencyCode });
}

/** Add `lmsCharge` (or null) to public events, so the charge shows before registering */
async function withEventCharge(events) {
  if (events.length === 0) return events;
  const settings = await getSettings();
  return events.map((event) => ({
    ...event,
    lmsCharge: chargeView(
      chargeFields(settings, { chargeUsd: settings?.eventChargeUsd ?? 0, fee: event.price, currencyCode: event.currencyCode })
    ),
  }));
}

/** Add `lmsCharge` (or null) to public catalogue courses */
async function withCourseCharge(courses) {
  if (courses.length === 0) return courses;
  const settings = await getSettings();
  return courses.map((course) => {
    const fee = Math.max(0, ...course.deliveryOptions.map((o) => o.price));
    const chargeUsd = settings ? courseChargeUsd(settings, course.durationWeeks) : 0;
    return { ...course, lmsCharge: chargeView(chargeFields(settings, { chargeUsd, fee, currencyCode: course.currencyCode })) };
  });
}

// ── Super admin earnings ────────────────────────────────────────────────────

/** A calendar day in Sri Lanka ("2026-12-29") as the moment it starts or ends */
function dayBound(value, label, end) {
  if (value === undefined || value === "") return undefined;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(value))
    ? new Date(`${value}T${end ? "23:59:59.999" : "00:00:00.000"}+05:30`)
    : new Date(NaN);
  if (Number.isNaN(date.getTime())) throw new BadRequestError(`${label} must be a date like 2026-12-29`);
  return date;
}

/** Every paid registration that carried an LMS charge, newest first, with totals */
async function getEarnings(query = {}) {
  const gte = dayBound(query.startDate, "startDate", false);
  const lte = dayBound(query.endDate, "endDate", true);
  const where = {
    status: "PAID",
    lmsChargeAmount: { gt: 0 },
    ...(gte || lte ? { paidAt: { ...(gte && { gte }), ...(lte && { lte }) } } : {}),
  };
  const common = {
    reference: true, firstName: true, lastName: true, email: true, amount: true, currencyCode: true,
    lmsChargeUsd: true, lmsChargeRate: true, lmsChargeAmount: true, paidAt: true,
  };
  const [courses, workshops, mockExams] = await Promise.all([
    prisma.courseRegistration.findMany({ where, select: { ...common, course: { select: { courseName: true, durationWeeks: true } } } }),
    prisma.workshopBooking.findMany({ where, select: { ...common, workshop: { select: { title: true } } } }),
    prisma.mockExamBooking.findMany({ where, select: { ...common, mockExam: { select: { title: true } } } }),
  ]);

  const row = (kind, title, durationWeeks) => (r) => ({
    kind,
    title: title(r),
    durationWeeks: durationWeeks ? durationWeeks(r) : null,
    reference: r.reference,
    name: [r.firstName, r.lastName].filter(Boolean).join(" "),
    email: r.email,
    currencyCode: r.currencyCode,
    instituteAmount: Number(r.amount),
    chargeUsd: Number(r.lmsChargeUsd),
    rate: Number(r.lmsChargeRate),
    chargeAmount: Number(r.lmsChargeAmount),
    totalPaid: round2(Number(r.amount) + Number(r.lmsChargeAmount)),
    paidAt: r.paidAt,
  });
  const registrations = [
    ...courses.map(row("COURSE", (r) => r.course.courseName, (r) => r.course.durationWeeks)),
    ...workshops.map(row("WORKSHOP", (r) => r.workshop.title)),
    ...mockExams.map(row("MOCK_EXAM", (r) => r.mockExam.title)),
  ].sort((a, b) => new Date(b.paidAt) - new Date(a.paidAt));

  const total = (rows) => ({
    count: rows.length,
    usd: round2(rows.reduce((sum, r) => sum + r.chargeUsd, 0)),
    lkr: round2(rows.filter((r) => r.currencyCode === "LKR").reduce((sum, r) => sum + r.chargeAmount, 0)),
  });
  return {
    total: total(registrations),
    byKind: Object.fromEntries(
      ["COURSE", "WORKSHOP", "MOCK_EXAM"].map((kind) => [kind, total(registrations.filter((r) => r.kind === kind))])
    ),
    registrations,
  };
}

module.exports = { getSettings, saveSettings, forCourse, forEvent, withEventCharge, withCourseCharge, getEarnings };

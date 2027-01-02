const prisma = require("../config/db");
const { BadRequestError, NotFoundError, ServiceUnavailableError } = require("../utils/errors");
const exchangeRate = require("./exchangeRate.service");
const { courseChargeUsd, chargeFields, chargeView, round2 } = require("../utils/lmsCharge");

const MAX_CHARGE_USD = 1000;
const MAX_TIERS = 12;

const HOUR_MS = 60 * 60 * 1000;
const REFRESH_AFTER_MS = 12 * HOUR_MS;
const RETRY_AFTER_MS = HOUR_MS;
/** A bigger move than this in one update is more likely a bad feed than a real one, so the old rate stays */
const MAX_JUMP = 0.1;

function shape(row) {
  return {
    isEnabled: row.isEnabled,
    usdToLkrRate: row.usdToLkrRate === null ? null : Number(row.usdToLkrRate),
    autoRate: row.autoRate,
    rateUpdatedAt: row.rateUpdatedAt,
    eventChargeUsd: Number(row.eventChargeUsd),
    courseTiers: row.courseTiers,
    updatedAt: row.createdAt,
  };
}

/** Due for an automatic update. Never true before a first rate is saved, so charging cannot start by itself */
function rateIsDue(row) {
  if (!row.isEnabled || !row.autoRate || row.usdToLkrRate === null) return false;
  return !row.rateCheckedAt || Date.now() - new Date(row.rateCheckedAt).getTime() > REFRESH_AFTER_MS;
}

/**
 * Bring an automatic rate up to date. There is no background job on Vercel, so the first
 * request after the rate is due does it. A failure keeps the last rate and retries in an hour.
 */
async function refreshRate(row) {
  const { settingId } = row;
  try {
    // One request claims the update; the others carry on with the rate they have
    const claimed = await prisma.lmsChargeSetting.updateMany({
      where: { settingId, OR: [{ rateCheckedAt: null }, { rateCheckedAt: { lt: new Date(Date.now() - REFRESH_AFTER_MS) } }] },
      data: { rateCheckedAt: new Date() },
    });
    if (claimed.count === 0) return row;

    const latest = await exchangeRate.fetchUsdToLkr();
    const jump = latest ? Math.abs(latest.rate / Number(row.usdToLkrRate) - 1) : 0;
    if (latest && jump <= MAX_JUMP) {
      return await prisma.lmsChargeSetting.update({
        where: { settingId },
        data: { usdToLkrRate: latest.rate, rateUpdatedAt: new Date() },
      });
    }
    if (latest) console.error(`[lms-charge] rate ${latest.rate} is too far from ${row.usdToLkrRate}; keeping the old one`);
    await prisma.lmsChargeSetting.update({
      where: { settingId },
      data: { rateCheckedAt: new Date(Date.now() - REFRESH_AFTER_MS + RETRY_AFTER_MS) },
    });
  } catch (error) {
    // Prices must still load when the rate cannot be updated
    console.error(`[lms-charge] rate update failed: ${error.message}`);
  }
  return row;
}

const latestRow = () => prisma.lmsChargeSetting.findFirst({ orderBy: { settingId: "desc" } });

/** The settings in force, or null when none were ever saved */
async function getSettings() {
  const row = await latestRow();
  if (!row) return null;
  return shape(rateIsDue(row) ? await refreshRate(row) : row);
}

/** Today's market rate, for the super admin to see before saving */
async function getMarketRate() {
  const latest = await exchangeRate.fetchUsdToLkr();
  if (!latest) throw new ServiceUnavailableError("Today's exchange rate could not be loaded. Try again shortly, or type your own rate.");
  return latest;
}

/** The rate to save: today's market rate, or the one typed in */
async function rateToSave(body) {
  if (body.autoRate !== true) {
    const rate = Number(body.usdToLkrRate);
    if (!exchangeRate.isSaneRate(rate)) {
      throw new BadRequestError(`Enter how many rupees one US dollar is worth (between ${exchangeRate.MIN_RATE} and ${exchangeRate.MAX_RATE})`);
    }
    return { autoRate: false, usdToLkrRate: Math.round(rate * 10000) / 10000 };
  }
  const now = new Date();
  const latest = await exchangeRate.fetchUsdToLkr();
  if (latest) return { autoRate: true, usdToLkrRate: latest.rate, rateCheckedAt: now, rateUpdatedAt: now };

  // The feed is down: other changes can still be saved on the last automatic rate
  const current = await latestRow();
  if (current?.autoRate && current.usdToLkrRate !== null) {
    return { autoRate: true, usdToLkrRate: current.usdToLkrRate, rateCheckedAt: current.rateCheckedAt, rateUpdatedAt: current.rateUpdatedAt };
  }
  throw new ServiceUnavailableError("Today's exchange rate could not be loaded. Try again shortly, or type your own rate.");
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
  if (typeof body.isEnabled !== "boolean") throw new BadRequestError("isEnabled must be true or false");
  const charges = {
    eventChargeUsd: parseUsd(body.eventChargeUsd, "The one-day event charge"),
    courseTiers: parseTiers(body.courseTiers),
  };
  const row = await prisma.lmsChargeSetting.create({
    data: { isEnabled: body.isEnabled, ...charges, ...(await rateToSave(body)), updatedBy: userId },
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

/** What an enrollment made by staff needs to record its LMS charge */
async function forManual(addedBy) {
  return { settings: await getSettings(), addedBy: addedBy ?? null };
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

/** Charges for students added by staff, as earnings rows. `reference` is unique across all rows */
async function listManualEarnings(createdAt) {
  const rows = await prisma.manualEnrollmentCharge.findMany({ where: { cancelledAt: null, ...(createdAt && { createdAt }) } });
  const studentId = { in: rows.map((r) => r.studentId) };
  const [enrollments, staff] = await Promise.all([
    prisma.enrollment.findMany({ where: { studentId }, select: { studentId: true, batch: { select: { courseId: true } } } }),
    prisma.user.findMany({ where: { userId: { in: rows.map((r) => r.addedBy).filter(Boolean) } }, select: { userId: true, fullName: true } }),
  ]);
  const enrolled = new Set(enrollments.map((e) => `${e.studentId}:${e.batch.courseId}`));
  const names = new Map(staff.map((u) => [u.userId, u.fullName]));
  return rows.map((r) => ({
    kind: "COURSE",
    source: "STAFF",
    chargeId: r.chargeId,
    title: r.courseName,
    durationWeeks: r.durationWeeks,
    reference: `staff-${r.chargeId}`,
    name: r.studentName,
    email: r.studentEmail,
    currencyCode: r.currencyCode,
    instituteAmount: Number(r.fee),
    chargeUsd: Number(r.lmsChargeUsd),
    rate: Number(r.lmsChargeRate),
    chargeAmount: Number(r.lmsChargeAmount),
    totalPaid: null,
    paidAt: r.createdAt,
    addedBy: names.get(r.addedBy) ?? null,
    receivedAt: r.receivedAt,
    stillEnrolled: enrolled.has(`${r.studentId}:${r.courseId}`),
  }));
}

/**
 * Mark charges for students added by staff as received from the institute, or not received.
 * @param {{ chargeIds: number[], received: boolean }} input
 */
async function setManualChargesReceived({ chargeIds, received } = {}) {
  const valid = (id) => Number.isInteger(id) && id > 0 && id < 2 ** 31;
  if (!Array.isArray(chargeIds) || chargeIds.length === 0 || chargeIds.length > 1000 || !chargeIds.every(valid)) {
    throw new BadRequestError("Choose at least one charge");
  }
  if (typeof received !== "boolean") throw new BadRequestError("received must be true or false");
  const { count } = await prisma.manualEnrollmentCharge.updateMany({
    where: { chargeId: { in: chargeIds }, cancelledAt: null, receivedAt: received ? null : { not: null } },
    data: { receivedAt: received ? new Date() : null },
  });
  return { updated: count };
}

/** Cancel the charge for a student added by mistake */
async function cancelManualCharge(chargeIdParam) {
  const chargeId = Number(chargeIdParam);
  const { count } = Number.isInteger(chargeId) && chargeId > 0 && chargeId < 2 ** 31
    ? await prisma.manualEnrollmentCharge.updateMany({ where: { chargeId, cancelledAt: null, receivedAt: null }, data: { cancelledAt: new Date() } })
    : { count: 0 };
  if (count === 0) throw new NotFoundError("This charge was not found, is already cancelled, or is marked as received");
  return { chargeId };
}

/** Every registration that carried an LMS charge (paid online, or added by staff), newest first, with totals */
async function getEarnings(query = {}) {
  const gte = dayBound(query.startDate, "startDate", false);
  const lte = dayBound(query.endDate, "endDate", true);
  const period = gte || lte ? { ...(gte && { gte }), ...(lte && { lte }) } : undefined;
  const where = {
    status: "PAID",
    lmsChargeAmount: { gt: 0 },
    ...(period && { paidAt: period }),
  };
  const common = {
    reference: true, firstName: true, lastName: true, email: true, amount: true, currencyCode: true,
    lmsChargeUsd: true, lmsChargeRate: true, lmsChargeAmount: true, paidAt: true,
  };
  const [courses, workshops, mockExams, manual] = await Promise.all([
    prisma.courseRegistration.findMany({ where, select: { ...common, course: { select: { courseName: true, durationWeeks: true } } } }),
    prisma.workshopBooking.findMany({ where, select: { ...common, workshop: { select: { title: true } } } }),
    prisma.mockExamBooking.findMany({ where, select: { ...common, mockExam: { select: { title: true } } } }),
    listManualEarnings(period),
  ]);

  const row = (kind, title, durationWeeks) => (r) => ({
    kind,
    source: "ONLINE",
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
    ...manual,
  ].sort((a, b) => new Date(b.paidAt) - new Date(a.paidAt));

  const total = (rows) => ({
    count: rows.length,
    usd: round2(rows.reduce((sum, r) => sum + r.chargeUsd, 0)),
    lkr: round2(rows.filter((r) => r.currencyCode === "LKR").reduce((sum, r) => sum + r.chargeAmount, 0)),
  });
  return {
    total: total(registrations),
    /** Part of the total that no candidate paid online, so the institute hands it over */
    addedByStaff: total(registrations.filter((r) => r.source === "STAFF")),
    staffReceived: total(registrations.filter((r) => r.source === "STAFF" && r.receivedAt)),
    staffOwed: total(registrations.filter((r) => r.source === "STAFF" && !r.receivedAt)),
    byKind: Object.fromEntries(
      ["COURSE", "WORKSHOP", "MOCK_EXAM"].map((kind) => [kind, total(registrations.filter((r) => r.kind === kind))])
    ),
    registrations,
  };
}

/** What the LMS charge has earned: all time, and in a period. Super admin only */
async function getChargeTotals(from, to) {
  const args = {
    where: { status: "PAID", lmsChargeAmount: { gt: 0 } },
    select: { lmsChargeUsd: true, lmsChargeAmount: true, currencyCode: true, paidAt: true },
  };
  const rows = (
    await Promise.all([
      prisma.courseRegistration.findMany(args),
      prisma.workshopBooking.findMany(args),
      prisma.mockExamBooking.findMany(args),
      prisma.manualEnrollmentCharge
        .findMany({ where: { cancelledAt: null }, select: { lmsChargeUsd: true, lmsChargeAmount: true, currencyCode: true, createdAt: true, receivedAt: true } })
        .then((list) => list.map(({ createdAt, ...r }) => ({ ...r, paidAt: createdAt, byStaff: true }))),
    ])
  ).flat();
  const total = (list) => ({
    count: list.length,
    usd: round2(list.reduce((sum, r) => sum + Number(r.lmsChargeUsd), 0)),
    lkr: round2(list.filter((r) => r.currencyCode === "LKR").reduce((sum, r) => sum + Number(r.lmsChargeAmount), 0)),
  });
  return { total: total(rows), addedByStaff: total(rows.filter((r) => r.byStaff)), staffOwed: total(rows.filter((r) => r.byStaff && !r.receivedAt)), period: total(rows.filter((r) => r.paidAt >= from && r.paidAt <= to)) };
}

module.exports = { getMarketRate, getChargeTotals, getSettings, saveSettings, forCourse, forEvent, forManual, cancelManualCharge, setManualChargesReceived, withEventCharge, withCourseCharge, getEarnings };

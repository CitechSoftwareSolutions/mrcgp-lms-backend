const prisma = require("../config/db");
const { BadRequestError } = require("../utils/errors");

/**
 * Money taken for workshops and mock exams.
 *
 * These are paid through their own booking tables, not through `payments`, so the course finance
 * figures never saw them. A booking counts once it is PAID, on the day it was paid.
 */

const KINDS = {
  WORKSHOP: { label: "Workshops" },
  MOCK_EXAM: { label: "Mock exams" },
};

const money = (value) => Math.round(Number(value || 0) * 100) / 100;

/**
 * Every paid workshop and mock exam booking.
 * @returns {Promise<Array<{kind: string, eventId: number, title: string, amount: number, paidAt: Date, reference: string, name: string, email: string}>>}
 */
async function listPaidBookings() {
  const [workshops, mockExams] = await Promise.all([
    prisma.workshopBooking.findMany({
      where: { status: "PAID" },
      select: {
        bookingId: true, workshopId: true, amount: true, paidAt: true, createdAt: true, reference: true,
        firstName: true, lastName: true, email: true, workshop: { select: { title: true } },
      },
    }),
    prisma.mockExamBooking.findMany({
      where: { status: "PAID" },
      select: {
        bookingId: true, mockExamId: true, amount: true, paidAt: true, createdAt: true, reference: true,
        firstName: true, lastName: true, email: true, mockExam: { select: { title: true } },
      },
    }),
  ]);

  const shape = (kind, eventId, title, b) => ({
    kind,
    eventId,
    title,
    amount: money(b.amount),
    paidAt: b.paidAt || b.createdAt,
    reference: b.reference,
    name: [b.firstName, b.lastName].filter(Boolean).join(" "),
    email: b.email,
  });

  return [
    ...workshops.map((b) => shape("WORKSHOP", b.workshopId, b.workshop.title, b)),
    ...mockExams.map((b) => shape("MOCK_EXAM", b.mockExamId, b.mockExam.title, b)),
  ];
}

const inRange = (row, from, to) => (!from || row.paidAt >= from) && (!to || row.paidAt <= to);

/** Total and count for one kind of event, or for both */
function totalOf(rows, kind) {
  const picked = kind ? rows.filter((r) => r.kind === kind) : rows;
  return { amount: money(picked.reduce((sum, r) => sum + r.amount, 0)), count: picked.length };
}

/**
 * The per-event figures: one row per workshop or mock exam that took money, biggest first.
 */
function byEvent(rows) {
  const map = new Map();
  for (const r of rows) {
    const key = `${r.kind}:${r.eventId}`;
    const entry = map.get(key) || { kind: r.kind, eventId: r.eventId, title: r.title, revenue: 0, bookings: 0 };
    entry.revenue = money(entry.revenue + r.amount);
    entry.bookings += 1;
    map.set(key, entry);
  }
  return [...map.values()].sort((a, b) => b.revenue - a.revenue);
}

/** The shape of a booking in the dashboard's "recent payments" list */
function asRecentPayment(row) {
  return {
    paymentId: `${row.kind}-${row.reference}`,
    transactionRef: row.reference,
    amount: row.amount,
    paymentMethod: "Online",
    status: "SUCCESS",
    paidAt: row.paidAt,
    source: row.kind,
    student: { studentId: null, studentCode: null, fullName: row.name || "Guest", email: row.email, profileImage: null },
    course: { courseId: null, courseName: row.title },
    batch: { batchId: null, batchName: KINDS[row.kind].label.replace(/s$/, "") },
  };
}

function parseBound(value, label) {
  if (value === undefined || value === null || value === "") return null;
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) throw new BadRequestError(`Invalid ${label}. Use an ISO 8601 date`);
  return date;
}

/**
 * Admin view: what workshops and mock exams earned in a date range.
 * @param {{startDate?: string, endDate?: string}} query
 */
async function getEventRevenue(query = {}) {
  const from = parseBound(query.startDate, "startDate");
  const to = parseBound(query.endDate, "endDate");
  const all = await listPaidBookings();
  const rows = all.filter((r) => inRange(r, from, to));

  return {
    period: {
      workshops: totalOf(rows, "WORKSHOP"),
      mockExams: totalOf(rows, "MOCK_EXAM"),
      total: totalOf(rows),
    },
    allTime: {
      workshops: totalOf(all, "WORKSHOP"),
      mockExams: totalOf(all, "MOCK_EXAM"),
      total: totalOf(all),
    },
    events: byEvent(rows),
    recent: rows
      .sort((a, b) => b.paidAt - a.paidAt)
      .slice(0, 50)
      .map((r) => ({ kind: r.kind, title: r.title, name: r.name, email: r.email, amount: r.amount, paidAt: r.paidAt, reference: r.reference })),
  };
}

module.exports = { listPaidBookings, inRange, totalOf, byEvent, asRecentPayment, getEventRevenue };

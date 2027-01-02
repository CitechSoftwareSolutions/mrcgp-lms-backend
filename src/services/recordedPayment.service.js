const crypto = require("crypto");
const prisma = require("../config/db");
const paymentRepository = require("../repositories/payment.repository");
const coursePriceRepository = require("../repositories/coursePrice.repository");
const coursePriceService = require("./coursePrice.service");
const { ONLINE_PAYMENT_METHOD, PENDING_PAYMENT_TTL_MS, PAYMENT_TRANSACTION_OPTIONS } = require("../config/paymentConstants");
const { BadRequestError, NotFoundError, ConflictError } = require("../utils/errors");

/**
 * Course fees that staff mark as paid, because the student paid the institute directly.
 * Each one is an ordinary SUCCESS payment with `recordedBy` set, so revenue, overdue lists
 * and LMS access treat it like any other payment. Only these can be undone.
 */

const METHODS = ["Cash", "Bank Transfer", "Card", "Cheque"];
const WAIVER = "SCHOLARSHIP_WAIVER";
const round2 = (n) => Math.round(n * 100) / 100;

const ENROLLMENT_SELECT = {
  enrollmentId: true,
  listPrice: true,
  offerPrice: true,
  priceLockedAt: true,
  courseOffer: { select: { startsAt: true, endsAt: true, cancelledAt: true } },
  batch: { select: { batchName: true, course: { select: { courseName: true, price: true, isFree: true, currencyCode: true } } } },
  paymentInstallments: { select: { installmentId: true, installmentNo: true, amountDue: true, dueDate: true, status: true }, orderBy: { installmentNo: "asc" } },
  payments: { select: { paymentId: true, amount: true, status: true, paymentMethod: true, paidAt: true, recordedBy: true } },
};

function parseId(value, label) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0 || id >= 2 ** 31) throw new BadRequestError(`Invalid ${label}`);
  return id;
}

/** What is still owed: the unpaid installments, or the fee minus payments when there is no plan */
function outstanding(enrollment, at = new Date()) {
  const unpaid = enrollment.paymentInstallments.filter((i) => i.status !== "PAID");
  if (enrollment.paymentInstallments.length > 0) {
    return { unpaid, balance: round2(unpaid.reduce((sum, i) => sum + Number(i.amountDue), 0)) };
  }
  const paid = enrollment.payments.filter((p) => p.status === "SUCCESS");
  if (enrollment.batch.course.isFree || paid.some((p) => p.paymentMethod === WAIVER)) return { unpaid, balance: 0 };
  const fee = coursePriceService.priceDue(enrollment, at).amount;
  return { unpaid, balance: Math.max(0, round2(fee - paid.reduce((sum, p) => sum + Number(p.amount), 0))) };
}

/** A pending payment that must be finished first. An abandoned online attempt does not count */
function findBlocking(payments, now = Date.now()) {
  return payments.find(
    (p) => p.status === "PENDING" && (p.paymentMethod !== ONLINE_PAYMENT_METHOD || now - new Date(p.paidAt).getTime() < PENDING_PAYMENT_TTL_MS)
  );
}
const blockingReason = (payment) =>
  payment.paymentMethod === ONLINE_PAYMENT_METHOD
    ? "The student is paying online right now. Please try again in a few minutes."
    : "The student has uploaded a bank slip for this course. Please approve or reject it in Bank Slips first.";

/** "2027-01-02" is a day in Sri Lanka. Today means now; an earlier day is recorded at noon */
function parsePaidOn(value, now = new Date()) {
  if (value === undefined || value === null || value === "") return now;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? new Date(`${value}T12:00:00+05:30`) : new Date(NaN);
  const day = (d) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Colombo" });
  if (Number.isNaN(date.getTime()) || day(date) !== value) throw new BadRequestError("Invalid payment date. Use a date such as 2027-01-02");
  if (value > day(now)) throw new BadRequestError("The payment date cannot be in the future");
  return value === day(now) ? now : date;
}

/** What a student owes for each course, and which of their payments staff recorded */
async function getStudentBalances(studentIdParam) {
  const studentId = parseId(studentIdParam, "student ID");
  const enrollments = await prisma.enrollment.findMany({ where: { studentId }, select: ENROLLMENT_SELECT, orderBy: { enrollmentId: "asc" } });
  const recorded = enrollments.flatMap((e) => e.payments).filter((p) => p.recordedBy && p.status === "SUCCESS");
  const staff = await prisma.user.findMany({ where: { userId: { in: recorded.map((p) => p.recordedBy) } }, select: { userId: true, fullName: true } });
  const names = new Map(staff.map((u) => [u.userId, u.fullName]));
  return {
    enrollments: enrollments.map((e) => {
      const { unpaid, balance } = outstanding(e);
      const blocking = findBlocking(e.payments);
      return {
        enrollmentId: e.enrollmentId,
        courseName: e.batch.course.courseName,
        batchName: e.batch.batchName,
        currencyCode: e.batch.course.currencyCode || "LKR",
        balance,
        blockedReason: blocking ? blockingReason(blocking) : null,
        unpaidInstallments: unpaid.map((i) => ({ installmentId: i.installmentId, installmentNo: i.installmentNo, amountDue: Number(i.amountDue), dueDate: i.dueDate })),
      };
    }),
    recordedPayments: recorded.map((p) => ({ paymentId: p.paymentId, recordedBy: names.get(p.recordedBy) ?? null })),
  };
}

/**
 * Mark one installment, or everything still owed for the course, as paid.
 * @param {string} enrollmentIdParam
 * @param {{ installmentId?: number, expectedAmount: number, paymentMethod: string, paidOn?: string, reference?: string }} body
 *        expectedAmount is what the staff member was shown; a different amount is refused
 * @param {number} staffUserId
 */
async function markPaid(enrollmentIdParam, body, staffUserId) {
  const { installmentId: installmentParam, expectedAmount, paymentMethod, paidOn, reference } = body || {};
  const enrollmentId = parseId(enrollmentIdParam, "enrollment ID");
  const installmentId = installmentParam === undefined || installmentParam === null ? null : parseId(installmentParam, "installment ID");
  if (!METHODS.includes(paymentMethod)) throw new BadRequestError(`Payment method must be one of: ${METHODS.join(", ")}`);
  if (typeof expectedAmount !== "number" || !(expectedAmount > 0)) throw new BadRequestError("The amount being marked as paid is required");
  const paidAt = parsePaidOn(paidOn);
  const ref = String(reference ?? "").trim();
  if (ref.length > 100) throw new BadRequestError("The reference must be at most 100 characters");

  // Close abandoned online attempts, and drop an offer price that had ended by the payment date
  const before = await prisma.enrollment.findUnique({ where: { enrollmentId }, select: ENROLLMENT_SELECT });
  if (!before) throw new NotFoundError("This student is no longer in the course");
  const blocking = findBlocking(before.payments);
  if (blocking) throw new ConflictError(blockingReason(blocking));
  for (const p of before.payments) {
    if (p.status === "PENDING") await paymentRepository.settlePendingPayment(p.paymentId, "FAILED");
  }
  await coursePriceService.expireOfferIfUnpaid(enrollmentId, paidAt);

  try {
    return await prisma.$transaction(async (tx) => {
      // The same lock online payments and bank slips take, so the fee cannot be paid twice
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${enrollmentId})`;
      const enrollment = await tx.enrollment.findUnique({ where: { enrollmentId }, select: ENROLLMENT_SELECT });
      if (!enrollment) throw new NotFoundError("This student is no longer in the course");
      const pending = findBlocking(enrollment.payments);
      if (pending) throw new ConflictError(blockingReason(pending));

      const { unpaid, balance } = outstanding(enrollment, paidAt);
      const settling = installmentId === null ? unpaid : unpaid.filter((i) => i.installmentId === installmentId);
      if (installmentId !== null && settling.length === 0) throw new ConflictError("This installment is already paid, or is not part of this course");
      const amount = installmentId === null ? balance : Number(settling[0].amountDue);
      if (!(amount > 0)) throw new ConflictError("There is nothing left to pay for this course");
      if (round2(expectedAmount) !== amount) throw new ConflictError("The amount owed has changed. Please refresh the page and check it.");

      const payment = await tx.payment.create({
        data: {
          enrollmentId,
          amount,
          paymentMethod,
          transactionRef: ref || `MAN-${crypto.randomBytes(6).toString("hex").toUpperCase()}`,
          status: "SUCCESS",
          paidAt,
          recordedBy: staffUserId,
        },
      });
      const ids = settling.map((i) => i.installmentId);
      const claimed = await tx.paymentInstallment.updateMany({
        where: { installmentId: { in: ids }, status: { not: "PAID" }, paymentId: null },
        data: { status: "PAID", paymentId: payment.paymentId },
      });
      if (claimed.count !== ids.length) throw new ConflictError("Another payment for this course is in progress. Please refresh the page and try again.");
      await coursePriceRepository.lockOfferPrice(enrollmentId, paidAt, tx);
      return { paymentId: payment.paymentId, amount, paymentMethod, transactionRef: payment.transactionRef, paidAt, installmentsPaid: ids.length };
    }, PAYMENT_TRANSACTION_OPTIONS);
  } catch (error) {
    if (error.code === "P2002") throw new ConflictError(`Another payment already uses the reference "${ref}"`);
    throw error;
  }
}

/** Undo a payment that staff recorded by mistake. It stays in the history as FAILED */
async function undoPayment(paymentIdParam) {
  const paymentId = parseId(paymentIdParam, "payment ID");
  return prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({ where: { paymentId } });
    if (!payment?.recordedBy) throw new NotFoundError("Only payments that staff marked as paid can be undone");
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${payment.enrollmentId})`;
    // The reference is freed, so the payment can be recorded again correctly
    const { count } = await tx.payment.updateMany({
      where: { paymentId, status: "SUCCESS" },
      data: { status: "FAILED", transactionRef: `${payment.transactionRef} (undone ${paymentId})` },
    });
    if (count !== 1) throw new ConflictError("This payment was already undone");
    await tx.paymentInstallment.updateMany({ where: { paymentId }, data: { status: "UNPAID", paymentId: null } });
    // This payment alone had secured the offer price
    const others = await tx.payment.count({ where: { enrollmentId: payment.enrollmentId, status: "SUCCESS" } });
    if (others === 0) {
      await tx.enrollment.updateMany({ where: { enrollmentId: payment.enrollmentId, priceLockedAt: payment.paidAt }, data: { priceLockedAt: null } });
    }
    return { paymentId };
  }, PAYMENT_TRANSACTION_OPTIONS);
}

module.exports = { getStudentBalances, markPaid, undoPayment };

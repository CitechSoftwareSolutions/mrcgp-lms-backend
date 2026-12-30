const repository = require("../repositories/paymentReminder.repository");
const courseRegistrationService = require("./courseRegistration.service");
const mockExamService = require("./mockExam.service");
const workshopService = require("./workshop.service");
const emailService = require("./email.service");
const { ONLINE_PAYMENT_METHOD } = require("../config/paymentConstants");
const { FRONTEND_URL } = require("../config/env");
const { AppError, BadRequestError, ConflictError, NotFoundError } = require("../utils/errors");

/**
 * People who registered on the website (or in the LMS) and have not paid, and the
 * "please pay" email staff can send them.
 */
const PREPARE = {
  COURSE: courseRegistrationService.prepareReminder,
  MOCK_EXAM: mockExamService.prepareReminder,
  WORKSHOP: workshopService.prepareReminder,
  INSTALLMENT: prepareInstallment,
};
const LIST_TYPES = ["COURSE", "MOCK_EXAM", "WORKSHOP"];
const WAIT_MINUTES = 10;

const titleCase = (text) => text.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

/** Amounts are the institute's fee: the LMS charge is only for the super admin and the candidate */
function formatUnpaid(row) {
  return {
    type: row.type,
    id: row.id,
    fullName: [row.first_name, row.last_name].filter(Boolean).join(" "),
    email: row.email,
    phone: row.phone,
    title: row.title,
    option: row.option ? titleCase(row.option) : null,
    amount: Number(row.amount),
    currencyCode: row.currency_code,
    /** They opened the bank's payment page but the payment did not go through */
    paymentStarted: row.payment_started,
    paymentFailed: row.status === "FAILED",
    registeredAt: row.created_at,
    eventDate: row.event_date,
    lastReminderAt: row.last_reminder_at,
    reminderCount: row.reminder_count,
    /** Why they can no longer pay; null when a reminder can be sent */
    blockedReason: row.blocked_reason,
  };
}

async function listUnpaid(query = {}) {
  const type = query.type ? String(query.type).toUpperCase() : null;
  if (type && !LIST_TYPES.includes(type)) throw new BadRequestError(`Type must be one of ${LIST_TYPES.join(", ")}`);
  const page = Math.min(100000, Math.max(1, Number.parseInt(query.page, 10) || 1));
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 20));
  const search = query.search ? String(query.search).trim().slice(0, 100) : "";
  const { items, counts } = await repository.listUnpaid({ type, search, skip: (page - 1) * limit, take: limit });
  const byType = Object.fromEntries(LIST_TYPES.map((t) => [t, counts[t] || 0]));
  const total = type ? byType[type] : LIST_TYPES.reduce((sum, t) => sum + byType[t], 0);
  return {
    items: items.map(formatUnpaid),
    counts: byType,
    pagination: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

async function prepareInstallment(installmentId) {
  const installment = await repository.findInstallment(installmentId);
  const user = installment?.enrollment.student?.user;
  if (!user) throw new NotFoundError("Installment not found");
  if (installment.status === "PAID" || installment.payment?.status === "SUCCESS") return { paid: true };
  // An abandoned card payment does not count: they still have to pay
  if (installment.payment?.status === "PENDING" && installment.payment.paymentMethod !== ONLINE_PAYMENT_METHOD) {
    throw new ConflictError("A bank slip for this installment is already waiting for approval");
  }
  const course = installment.enrollment.batch.course;
  return {
    email: {
      to: user.email,
      fullName: user.fullName,
      itemType: "Course",
      itemLabel: `${course.courseName} (installment ${installment.installmentNo})`,
      dateLabel: "Due date",
      dateText: new Date(installment.dueDate).toLocaleDateString("en-GB", {
        timeZone: "Asia/Colombo", day: "numeric", month: "long", year: "numeric",
      }),
      amount: Number(installment.amountDue),
      lmsChargeAmount: 0,
      currencyCode: course.currencyCode || "LKR",
      payUrl: `${FRONTEND_URL.replace(/\/$/, "")}/student/payments`,
      isInstallment: true,
    },
  };
}

/**
 * Email one person their payment link. The bank is asked first: someone who paid but never
 * came back to the site is confirmed instead of being chased.
 * @returns {Promise<{ sent: boolean, alreadyPaid: boolean, email?: string, lastReminderAt?: Date, reminderCount?: number }>}
 */
async function sendReminder(typeParam, idParam) {
  const type = String(typeParam).toUpperCase().replace(/-/g, "_");
  const id = Number(idParam);
  if (!Object.hasOwn(PREPARE, type) || !Number.isInteger(id) || id <= 0 || id > 2147483647) {
    throw new NotFoundError("Registration not found");
  }

  const prepared = await PREPARE[type](id);
  if (prepared.paid) return { sent: false, alreadyPaid: true };

  const before = await repository.findReminder(type, id);
  const now = new Date();
  if (!(await repository.claim(type, id, { now, since: new Date(now.getTime() - WAIT_MINUTES * 60000) }))) {
    throw new ConflictError(`A reminder was sent in the last ${WAIT_MINUTES} minutes`);
  }
  const result = await emailService.sendPaymentReminder(prepared.email);
  if (!result.sent) {
    await repository.release(type, id, { now, previous: before.lastReminderAt });
    throw new AppError("The email could not be sent. Please try again.", 502);
  }
  return { sent: true, alreadyPaid: false, email: prepared.email.to, ...(await repository.findReminder(type, id)) };
}

module.exports = { listUnpaid, sendReminder, countUnpaid: repository.countUnpaid };

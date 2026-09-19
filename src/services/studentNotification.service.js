const prisma = require("../config/db");
const settingsRepository = require("../repositories/settings.repository");
const studentSettingsService = require("./student-settings.service");
const { BANK_TRANSFER_METHOD, PENDING_PAYMENT_TTL_MS } = require("../config/paymentConstants");
const { resolveTokenStudentId } = require("../middleware/studentAccess");

/**
 * In-app reminders for students: payments that are due or overdue, and quizzes
 * that are about to start or are open now.
 *
 * Nothing runs in the background. A student's reminders are brought up to date
 * whenever their notifications are loaded (at most every couple of minutes):
 *   - a reminder is created once per installment / quiz and stage;
 *   - a reminder that no longer applies (paid, quiz over, moved on to a
 *     later stage) is marked as read instead of nagging the student.
 */

const KINDS = {
  PAYMENT_DUE_SOON: "PAYMENT_DUE_SOON",
  PAYMENT_URGENT: "PAYMENT_URGENT",
  PAYMENT_OVERDUE: "PAYMENT_OVERDUE",
  QUIZ_STARTING_SOON: "QUIZ_STARTING_SOON",
  QUIZ_OPEN: "QUIZ_OPEN",
};
const ALL_KINDS = Object.values(KINDS);

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const SOON_WITHIN_DAYS = 7;
const DEFAULT_URGENT_WITHIN_DAYS = 3;
/** A quiz is announced this long before it opens */
const QUIZ_HEADS_UP_MS = 24 * HOUR_MS;
/** Two-integer advisory locks live apart from the single-integer ones the payment code takes */
const LOCK_NAMESPACE = 7301;
const TRANSACTION_OPTIONS = { maxWait: 15000, timeout: 30000 };
/** Do not re-check a student more often than this */
const SYNC_MIN_INTERVAL_MS = 2 * 60 * 1000;
const LEARNING_ENROLLMENT_STATUSES = ["ACTIVE", "COMPLETED"];

const lastSyncAt = new Map();

/* ------------------------------------------------------------------ */
/* Formatting that follows the administrator's settings                 */
/* ------------------------------------------------------------------ */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Minutes east of UTC for a setting such as "Asia/Colombo (GMT+05:30)" (0 when unknown) */
function timezoneOffsetMinutes(timezone, at = new Date()) {
  const text = String(timezone || "");
  const explicit = /GMT\s*([+-])(\d{1,2})(?::?(\d{2}))?/i.exec(text);
  if (explicit) {
    const minutes = Number(explicit[2]) * 60 + Number(explicit[3] || 0);
    return explicit[1] === "-" ? -minutes : minutes;
  }
  const zone = /^([A-Za-z_]+(?:\/[A-Za-z_+-]+)+)/.exec(text);
  if (zone) {
    try {
      const part = new Intl.DateTimeFormat("en-US", { timeZone: zone[1], timeZoneName: "longOffset" })
        .formatToParts(at)
        .find((p) => p.type === "timeZoneName");
      const parsed = part && /GMT([+-])(\d{2}):(\d{2})/.exec(part.value);
      if (parsed) {
        const minutes = Number(parsed[2]) * 60 + Number(parsed[3]);
        return parsed[1] === "-" ? -minutes : minutes;
      }
    } catch {
      /* unknown zone: fall through */
    }
  }
  return 0;
}

/** A date in the administrator's chosen format; `offsetMinutes` shifts a timestamp into their timezone */
function formatDate(date, format, offsetMinutes = 0) {
  const shifted = new Date(new Date(date).getTime() + offsetMinutes * 60_000);
  const y = shifted.getUTCFullYear();
  const m = shifted.getUTCMonth() + 1;
  const d = shifted.getUTCDate();
  const dd = String(d).padStart(2, "0");
  const mm = String(m).padStart(2, "0");
  switch (format) {
    case "MM/DD/YYYY":
      return `${mm}/${dd}/${y}`;
    case "YYYY-MM-DD":
      return `${y}-${mm}-${dd}`;
    case "D MMMM YYYY":
      return `${d} ${MONTHS[m - 1]} ${y}`;
    case "MMM D, YYYY":
      return `${MONTHS[m - 1].slice(0, 3)} ${d}, ${y}`;
    case "DD.MM.YYYY":
      return `${dd}.${mm}.${y}`;
    case "YYYY/MM/DD":
      return `${y}/${mm}/${dd}`;
    case "DD/MM/YYYY":
    default:
      return `${dd}/${mm}/${y}`;
  }
}

function formatTime(date, offsetMinutes = 0) {
  const shifted = new Date(new Date(date).getTime() + offsetMinutes * 60_000);
  const hours = shifted.getUTCHours();
  const minutes = String(shifted.getUTCMinutes()).padStart(2, "0");
  return `${hours % 12 || 12}:${minutes} ${hours >= 12 ? "PM" : "AM"}`;
}

function formatMoney(amount, symbol) {
  const value = Number(amount).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  return `${symbol} ${value}`;
}

/** Whole calendar days from `today` to `due` (both are UTC midnights); negative = past due */
function daysBetween(today, due) {
  return Math.round((due.getTime() - today.getTime()) / DAY_MS);
}

/* ------------------------------------------------------------------ */
/* What should this student be reminded about right now?                */
/* ------------------------------------------------------------------ */

/**
 * The reminders that apply to a student at `now`, as data (nothing is written).
 * Pure apart from the reads it is given, so it can be tested on its own.
 */
function buildReminders({ installments, exams, finalEligibleCourseIds, settings, preferences, now }) {
  const general = settings.general || {};
  const payment = settings.payment || {};
  // The switches on the student's Settings > Notifications screen (all on unless switched off)
  const notificationPrefs = (preferences && preferences.notifications) || {};
  const inAppOn = notificationPrefs.channels?.inApp !== false;
  const remindAboutInstallments = inAppOn && notificationPrefs.payments?.installmentReminder !== false;
  const remindAboutOverdue = inAppOn && notificationPrefs.payments?.paymentOverdue !== false;
  const remindAboutUpcomingQuiz = inAppOn && notificationPrefs.exams?.upcomingExam !== false;
  const remindAboutOpenQuiz = inAppOn && notificationPrefs.exams?.examReminder !== false;

  const offset = timezoneOffsetMinutes(general.timezone, now);
  const dateFormat = general.dateFormat || "DD/MM/YYYY";
  const symbol = payment.currencySymbol || "Rs.";
  const urgentDays = Number(payment.installmentReminderDays) > 0 ? Number(payment.installmentReminderDays) : DEFAULT_URGENT_WITHIN_DAYS;

  // "Today" as the administrator's timezone sees it, as a UTC midnight to compare with due dates
  const localNow = new Date(now.getTime() + offset * 60_000);
  const today = new Date(Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth(), localNow.getUTCDate()));

  const reminders = [];

  if (remindAboutInstallments || remindAboutOverdue) {
    for (const inst of installments) {
      const pending = inst.payment && inst.payment.status === "PENDING";
      const stillPending =
        pending &&
        (inst.payment.paymentMethod === BANK_TRANSFER_METHOD ||
          now.getTime() - new Date(inst.payment.paidAt).getTime() < PENDING_PAYMENT_TTL_MS);
      // A payment or slip that is already on its way needs no nagging
      if (stillPending) continue;

      const due = new Date(inst.dueDate);
      const dueDay = new Date(Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate()));
      const days = daysBetween(today, dueDay);
      const what = `Installment ${inst.installmentNo} of ${inst.courseName} (${formatMoney(inst.amountDue, symbol)})`;
      const dueText = formatDate(dueDay, dateFormat);

      let kind = null;
      let title = "";
      let message = "";
      if (days < 0 || inst.status === "OVERDUE") {
        if (payment.enableOverdueAlerts === false || !remindAboutOverdue) continue;
        kind = KINDS.PAYMENT_OVERDUE;
        title = "Payment overdue";
        message = `${what} was due on ${dueText}. Please pay as soon as possible.`;
      } else if (!remindAboutInstallments) {
        continue;
      } else if (days <= urgentDays) {
        kind = KINDS.PAYMENT_URGENT;
        title = days === 0 ? "Payment due today" : "Payment due very soon";
        message = `${what} is due on ${dueText}. Please pay before then.`;
      } else if (days <= SOON_WITHIN_DAYS) {
        kind = KINDS.PAYMENT_DUE_SOON;
        title = "Upcoming payment";
        message = `${what} is due on ${dueText}.`;
      }
      if (kind) {
        reminders.push({ kind, targetId: inst.installmentId, title, message, notifType: "TRANSACTIONAL" });
      }
    }
  }

  if (remindAboutUpcomingQuiz || remindAboutOpenQuiz) {
    for (const exam of exams) {
      const isFinal = exam.category === "final" || exam.examType === "FINAL";
      if (isFinal && !finalEligibleCourseIds.has(exam.courseId)) continue;

      const startAt = new Date(exam.startAt);
      const endAt = new Date(exam.endAt);
      const noun = exam.examType === "QUIZ" ? "Quiz" : "Exam";
      const label = `"${exam.title}"${exam.courseName ? ` (${exam.courseName})` : ""}`;
      const minutes = `${exam.durationMins} minute${exam.durationMins === 1 ? "" : "s"}`;

      if (startAt.getTime() > now.getTime()) {
        if (!remindAboutUpcomingQuiz || startAt.getTime() - now.getTime() > QUIZ_HEADS_UP_MS) continue;
        reminders.push({
          kind: KINDS.QUIZ_STARTING_SOON,
          targetId: exam.examId,
          title: `${noun} starting soon`,
          message: `${label} opens on ${formatDate(startAt, dateFormat, offset)} at ${formatTime(startAt, offset)} and lasts ${minutes}.`,
          notifType: "ACADEMIC",
        });
      } else if (remindAboutOpenQuiz && endAt.getTime() > now.getTime() && exam.attemptCount === 0) {
        reminders.push({
          kind: KINDS.QUIZ_OPEN,
          targetId: exam.examId,
          title: `${noun} is open now`,
          message: `${label} is open until ${formatDate(endAt, dateFormat, offset)} at ${formatTime(endAt, offset)}. You have ${minutes} once you start.`,
          notifType: "ACADEMIC",
        });
      }
    }
  }

  return reminders;
}

/* ------------------------------------------------------------------ */
/* Reading what the reminders depend on                                 */
/* ------------------------------------------------------------------ */

async function loadReminderInputs(studentId, now) {
  const enrollments = await prisma.enrollment.findMany({
    where: { studentId, status: { in: LEARNING_ENROLLMENT_STATUSES } },
    select: { batchId: true, accessStatus: true },
  });
  const openBatchIds = enrollments.filter((e) => e.accessStatus === "OPEN").map((e) => e.batchId);

  const [installmentRows, examRows] = await Promise.all([
    prisma.paymentInstallment.findMany({
      where: {
        status: { not: "PAID" },
        enrollment: { studentId, status: { in: LEARNING_ENROLLMENT_STATUSES } },
      },
      select: {
        installmentId: true,
        installmentNo: true,
        dueDate: true,
        amountDue: true,
        status: true,
        payment: { select: { status: true, paymentMethod: true, paidAt: true } },
        enrollment: { select: { batch: { select: { course: { select: { courseName: true } } } } } },
      },
      orderBy: { dueDate: "asc" },
    }),
    openBatchIds.length === 0
      ? Promise.resolve([])
      : prisma.exam.findMany({
          where: {
            batchId: { in: openBatchIds },
            status: "PUBLISHED",
            examType: { not: "MOCK" },
            endAt: { gt: now },
            startAt: { lte: new Date(now.getTime() + QUIZ_HEADS_UP_MS) },
          },
          select: {
            examId: true,
            title: true,
            examType: true,
            category: true,
            startAt: true,
            endAt: true,
            durationMins: true,
            batch: { select: { courseId: true, course: { select: { courseName: true } } } },
            examAttempts: { where: { studentId }, select: { attemptId: true } },
          },
          orderBy: { startAt: "asc" },
        }),
  ]);

  const exams = examRows.map((e) => ({
    examId: e.examId,
    title: e.title,
    examType: e.examType,
    category: e.category,
    startAt: e.startAt,
    endAt: e.endAt,
    durationMins: e.durationMins,
    courseId: e.batch?.courseId,
    courseName: e.batch?.course?.courseName || "",
    attemptCount: e.examAttempts.length,
  }));

  // Only look up final-exam eligibility if a final exam is actually in play
  let finalEligibleCourseIds = new Set();
  if (exams.some((e) => e.category === "final" || e.examType === "FINAL")) {
    const access = await prisma.finalMockAccess.findMany({
      where: { studentId, isEligible: true },
      select: { courseId: true },
    });
    finalEligibleCourseIds = new Set(access.map((a) => a.courseId));
  }

  const installments = installmentRows.map((i) => ({
    installmentId: i.installmentId,
    installmentNo: i.installmentNo,
    dueDate: i.dueDate,
    amountDue: Number(i.amountDue),
    status: i.status,
    payment: i.payment,
    courseName: i.enrollment?.batch?.course?.courseName || "your course",
  }));

  return { installments, exams, finalEligibleCourseIds };
}

/* ------------------------------------------------------------------ */
/* Bringing a student's reminders up to date                            */
/* ------------------------------------------------------------------ */

async function findSystemAuthor() {
  const admin = await prisma.user.findFirst({
    where: { role: "ADMIN" },
    orderBy: [{ status: "asc" }, { userId: "asc" }],
    select: { userId: true },
  });
  return admin ? admin.userId : null;
}

const reminderKey = (kind, targetId) => `${kind}:${targetId}`;

/**
 * Create the reminders a student should now have and retire the ones that no
 * longer apply. Safe to call repeatedly and concurrently.
 * @returns {Promise<{ created: number, retired: number }>}
 */
async function syncStudentReminders(userId, studentId, { now = new Date(), force = false } = {}) {
  const previous = lastSyncAt.get(userId);
  if (!force && previous && now.getTime() - previous < SYNC_MIN_INTERVAL_MS) {
    return { created: 0, retired: 0, skipped: true };
  }

  const [inputs, settings, preferences, authorId] = await Promise.all([
    loadReminderInputs(studentId, now),
    settingsRepository.getSystemSettings(),
    studentSettingsService.getStudentPreferences(userId),
    findSystemAuthor(),
  ]);
  // Notifications need an author; without any administrator there is nobody to attribute them to
  if (!authorId) return { created: 0, retired: 0 };

  const reminders = buildReminders({ ...inputs, settings, preferences, now });
  const wanted = new Map(reminders.map((r) => [reminderKey(r.kind, r.targetId), r]));
  const wantedTargetIds = [...new Set(reminders.map((r) => r.targetId))];

  const result = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK_NAMESPACE}, ${userId})`;

    // Everything unread, plus anything (read or not) about the targets we are about to create
    const existing = await tx.notificationRecipient.findMany({
      where: {
        userId,
        notification: { targetType: { in: ALL_KINDS } },
        OR: [{ isRead: false }, ...(wantedTargetIds.length > 0 ? [{ notification: { targetId: { in: wantedTargetIds } } }] : [])],
      },
      select: {
        id: true,
        isRead: true,
        notification: { select: { targetType: true, targetId: true } },
      },
    });

    const have = new Set(existing.map((r) => reminderKey(r.notification.targetType, r.notification.targetId)));

    let created = 0;
    for (const [key, reminder] of wanted) {
      if (have.has(key)) continue;
      await tx.notification.create({
        data: {
          title: reminder.title,
          message: reminder.message,
          notifType: reminder.notifType,
          targetType: reminder.kind,
          targetId: reminder.targetId,
          createdBy: authorId,
          recipients: { create: { userId } },
        },
      });
      created += 1;
    }

    // Unread reminders that no longer apply: paid, quiz over, or superseded by a later stage
    const staleIds = existing
      .filter((r) => !r.isRead && !wanted.has(reminderKey(r.notification.targetType, r.notification.targetId)))
      .map((r) => r.id);
    if (staleIds.length > 0) {
      await tx.notificationRecipient.updateMany({
        where: { id: { in: staleIds } },
        data: { isRead: true, readAt: now },
      });
    }

    return { created, retired: staleIds.length };
  }, TRANSACTION_OPTIONS);

  // Only a successful refresh earns the quiet period; a failed one is retried on the next request
  lastSyncAt.set(userId, now.getTime());
  return result;
}

/* ------------------------------------------------------------------ */
/* Listing                                                              */
/* ------------------------------------------------------------------ */

async function listNotifications(userId, limit = 20) {
  const take = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const [rows, unreadCount] = await Promise.all([
    prisma.notificationRecipient.findMany({
      where: { userId },
      include: { notification: true },
      orderBy: { notification: { createdAt: "desc" } },
      take,
    }),
    prisma.notificationRecipient.count({ where: { userId, isRead: false } }),
  ]);

  return {
    unreadCount,
    notifications: rows.map((row) => ({
      id: row.notificationId,
      recipientId: row.id,
      title: row.notification?.title || "Notification",
      message: row.notification?.message || "",
      notifType: row.notification?.notifType || "SYSTEM",
      targetType: row.notification?.targetType || null,
      targetId: row.notification?.targetId ?? null,
      isRead: row.isRead,
      createdAt: row.notification?.createdAt,
    })),
  };
}

/**
 * A signed-in user's notifications. For a student the reminders are brought up
 * to date first; if that fails the existing notifications are still returned.
 */
async function getNotificationsForUser(user, { limit } = {}) {
  if (user.role === "STUDENT") {
    try {
      const studentId = await resolveTokenStudentId(user);
      if (studentId) await syncStudentReminders(user.userId, studentId);
    } catch (error) {
      console.error("Could not refresh student reminders:", error.message);
    }
  }
  return listNotifications(user.userId, limit);
}

module.exports = {
  KINDS,
  buildReminders,
  timezoneOffsetMinutes,
  formatDate,
  syncStudentReminders,
  listNotifications,
  getNotificationsForUser,
};

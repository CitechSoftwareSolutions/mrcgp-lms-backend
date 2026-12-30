const { Prisma } = require("@prisma/client");
const prisma = require("../config/db");

/** Which table keeps each kind of thing that can be reminded about */
const MODELS = {
  COURSE: ["courseRegistration", "registrationId"],
  MOCK_EXAM: ["mockExamBooking", "bookingId"],
  WORKSHOP: ["workshopBooking", "bookingId"],
  INSTALLMENT: ["paymentInstallment", "installmentId"],
};

/** One kind of event booking; a person who already holds a paid place is not "unpaid" */
const eventRows = ({ type, bookings, events, eventId, date }) => Prisma.sql`
  SELECT ${type} AS type, b.booking_id AS id, b.first_name, b.last_name, b.email, b.phone,
         e.title, NULL::text AS option, b.amount, b.currency_code, b.status::text AS status,
         b.order_id IS NOT NULL AS payment_started, b.created_at, b.last_reminder_at, b.reminder_count,
         e.${date} AS event_date,
         CASE WHEN e.status::text <> 'PUBLISHED' THEN 'Registration is closed'
              WHEN NOT e.keep_public_after_date AND e.${date} <= (now() AT TIME ZONE 'UTC') THEN 'Already taken place'
              WHEN (SELECT count(*) FROM ${bookings} p WHERE p.${eventId} = b.${eventId} AND p.status::text = 'PAID') >= e.total_slots
                THEN 'Fully booked'
         END AS blocked_reason
    FROM ${bookings} b JOIN ${events} e ON e.${eventId} = b.${eventId}
   WHERE b.status::text <> 'PAID'
     AND NOT EXISTS (SELECT 1 FROM ${bookings} p
                      WHERE p.${eventId} = b.${eventId} AND p.status::text = 'PAID' AND lower(p.email) = lower(b.email))`;

/** Everyone who registered for a course, mock exam or workshop and has not paid */
const UNPAID = Prisma.sql`
  SELECT 'COURSE' AS type, r.registration_id AS id, r.first_name, r.last_name, r.email, r.phone,
         c.course_name AS title, r.format::text || ' ' || r.mode::text AS option, r.amount, r.currency_code,
         r.status::text AS status, r.order_id IS NOT NULL AS payment_started, r.created_at,
         r.last_reminder_at, r.reminder_count, NULL::timestamp AS event_date,
         CASE WHEN c.status::text <> 'ACTIVE' THEN 'Registration is closed' END AS blocked_reason
    FROM course_registrations r JOIN courses c ON c.course_id = r.course_id
   WHERE r.status::text <> 'PAID'
     AND NOT EXISTS (SELECT 1 FROM course_registrations p
                      WHERE p.course_id = r.course_id AND p.status::text = 'PAID' AND lower(p.email) = lower(r.email))
     AND NOT EXISTS (SELECT 1 FROM enrollments n
                       JOIN batches t ON t.batch_id = n.batch_id
                       JOIN students s ON s.student_id = n.student_id
                       JOIN users u ON u.user_id = s.user_id
                      WHERE t.course_id = r.course_id AND n.status::text <> 'COMPLETED' AND lower(u.email) = lower(r.email))
  UNION ALL ${eventRows({
    type: "MOCK_EXAM",
    bookings: Prisma.raw("mock_exam_bookings"),
    events: Prisma.raw("mock_exams"),
    eventId: Prisma.raw("mock_exam_id"),
    date: Prisma.raw("exam_date"),
  })}
  UNION ALL ${eventRows({
    type: "WORKSHOP",
    bookings: Prisma.raw("workshop_bookings"),
    events: Prisma.raw("workshops"),
    eventId: Prisma.raw("workshop_id"),
    date: Prisma.raw("starts_at"),
  })}`;

async function listUnpaid({ type, search, skip, take }) {
  const like = search ? `%${search.replace(/[\\%_]/g, "\\$&")}%` : null;
  const matches = like
    ? Prisma.sql`WHERE (concat_ws(' ', first_name, last_name) ILIKE ${like} OR email ILIKE ${like} OR phone ILIKE ${like} OR title ILIKE ${like})`
    : Prisma.empty;
  const ofType = type ? Prisma.sql`WHERE type = ${type}` : Prisma.empty;
  const [items, counts] = await Promise.all([
    prisma.$queryRaw`
      WITH unpaid AS (${UNPAID}), found AS (SELECT * FROM unpaid ${matches})
      SELECT * FROM found ${ofType} ORDER BY created_at DESC, type, id DESC OFFSET ${skip} LIMIT ${take}`,
    prisma.$queryRaw`
      WITH unpaid AS (${UNPAID})
      SELECT type, count(*)::int AS count FROM unpaid ${matches} GROUP BY type`,
  ]);
  return { items, counts: Object.fromEntries(counts.map((c) => [c.type, c.count])) };
}

async function countUnpaid() {
  const [{ count }] = await prisma.$queryRaw`WITH unpaid AS (${UNPAID}) SELECT count(*)::int AS count FROM unpaid`;
  return count;
}

/**
 * Record a reminder before it is sent, unless one went out since `since`. One statement,
 * so two people pressing the button together send one email.
 * @returns {Promise<boolean>}
 */
async function claim(type, id, { now, since }) {
  const [model, key] = MODELS[type];
  const { count } = await prisma[model].updateMany({
    where: { [key]: id, OR: [{ lastReminderAt: null }, { lastReminderAt: { lt: since } }] },
    data: { lastReminderAt: now, reminderCount: { increment: 1 } },
  });
  return count === 1;
}

/** The reminder was not sent after all */
async function release(type, id, { now, previous }) {
  const [model, key] = MODELS[type];
  await prisma[model].updateMany({
    where: { [key]: id, lastReminderAt: now },
    data: { lastReminderAt: previous, reminderCount: { decrement: 1 } },
  });
}

async function findReminder(type, id) {
  const [model, key] = MODELS[type];
  return prisma[model].findUnique({ where: { [key]: id }, select: { lastReminderAt: true, reminderCount: true } });
}

async function findInstallment(installmentId) {
  return prisma.paymentInstallment.findUnique({
    where: { installmentId },
    include: {
      payment: { select: { status: true, paymentMethod: true } },
      enrollment: {
        select: {
          student: { select: { user: { select: { fullName: true, email: true } } } },
          batch: { select: { course: { select: { courseName: true, currencyCode: true } } } },
        },
      },
    },
  });
}

module.exports = { listUnpaid, countUnpaid, claim, release, findReminder, findInstallment };

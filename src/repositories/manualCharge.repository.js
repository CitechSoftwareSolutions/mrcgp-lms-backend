const { courseChargeUsd, chargeFields } = require("../utils/lmsCharge");

/**
 * The LMS charge for students whom staff add to a course.
 *
 * Call inside the transaction that enrolls them, so neither is saved without the other.
 * A student is charged once per course. Nothing is recorded when:
 *   - they already paid online for the course (that payment carried the charge);
 *   - the place is free, or no charge applies under the current settings.
 *
 * @param {object} tx
 * @param {object} params
 * @param {number[]} params.enrollmentIds
 * @param {object|null} params.settings  lmsChargeService.getSettings(), read before the transaction
 * @param {number|null} [params.addedBy] the staff member's user id
 * @param {number} [params.fee]          what was agreed for these students; else the price on the enrollment
 * @param {Date} [params.at]
 */
async function recordManualCharges(tx, { enrollmentIds, settings, addedBy = null, fee, at = new Date() }) {
  if (!settings?.isEnabled || enrollmentIds.length === 0) return;
  const enrollments = await tx.enrollment.findMany({
    where: { enrollmentId: { in: enrollmentIds } },
    select: {
      enrollmentId: true, studentId: true, listPrice: true, offerPrice: true,
      student: { select: { studentCode: true, user: { select: { fullName: true, email: true } } } },
      batch: { select: { course: { select: { courseId: true, courseName: true, durationWeeks: true, price: true, isFree: true, currencyCode: true } } } },
    },
  });

  for (const { enrollmentId, studentId, listPrice, offerPrice, student, batch: { course } } of enrollments) {
    const amount = course.isFree ? 0 : Number(fee ?? offerPrice ?? listPrice ?? course.price);
    const currencyCode = course.currencyCode || "LKR";
    const charge = chargeFields(settings, { chargeUsd: courseChargeUsd(settings, course.durationWeeks), fee: amount, currencyCode });
    if (!(charge.lmsChargeAmount > 0)) continue;

    const paidOnline = await tx.courseRegistration.findFirst({
      where: {
        status: "PAID",
        OR: [{ enrollmentId }, { courseId: course.courseId, OR: [{ studentId }, { email: { equals: student.user.email, mode: "insensitive" } }] }],
      },
      select: { registrationId: true },
    });
    if (paidOnline) continue;

    const key = { studentId, courseId: course.courseId };
    const data = {
      ...key,
      studentCode: student.studentCode,
      studentName: student.user.fullName,
      studentEmail: student.user.email,
      courseName: course.courseName,
      durationWeeks: course.durationWeeks,
      fee: amount,
      currencyCode,
      ...charge,
      addedBy,
      createdAt: at,
      cancelledAt: null,
      receivedAt: null,
    };
    // Added again after a cancelled charge: charge afresh. Still charged: leave it as it was
    await tx.manualEnrollmentCharge.updateMany({ where: { ...key, cancelledAt: { not: null } }, data });
    await tx.manualEnrollmentCharge.createMany({ data, skipDuplicates: true });
  }
}

/**
 * A student moved to another course: the charge moves with them instead of being added twice.
 * An unpaid charge becomes the new course's amount; one the institute has paid keeps its amount.
 */
async function moveManualCharge(tx, { enrollmentId, studentId, fromCourseId, settings, addedBy }) {
  const stillThere = await tx.enrollment.count({ where: { studentId, batch: { courseId: fromCourseId } } });
  const old = stillThere
    ? null
    : await tx.manualEnrollmentCharge.findFirst({ where: { studentId, courseId: fromCourseId, cancelledAt: null } });
  if (old?.receivedAt) {
    const { batch: { course } } = await tx.enrollment.findUnique({
      where: { enrollmentId },
      select: { batch: { select: { course: { select: { courseId: true, courseName: true, durationWeeks: true } } } } },
    });
    const key = { studentId, courseId: course.courseId };
    await tx.manualEnrollmentCharge.deleteMany({ where: { ...key, cancelledAt: { not: null } } });
    // Already charged for the new course as well: both charges stand
    if (await tx.manualEnrollmentCharge.count({ where: key })) return;
    await tx.manualEnrollmentCharge.update({ where: { chargeId: old.chargeId }, data: course });
    return;
  }
  // With the charge switched off there is nothing to replace it with, so it stays
  if (old && settings?.isEnabled) await tx.manualEnrollmentCharge.delete({ where: { chargeId: old.chargeId } });
  await recordManualCharges(tx, { enrollmentIds: [enrollmentId], settings, addedBy, at: old?.createdAt });
}

module.exports = { recordManualCharges, moveManualCharge };

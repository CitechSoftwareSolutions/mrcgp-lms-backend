const prisma = require("../config/db");
const paymentAccessService = require("./paymentAccess.service");

/**
 * The online class links a student may use right now: one per batch they are actively enrolled in.
 *
 * Left out: finished or suspended enrolments, access switched off, batches that are not running,
 * and batches with an overdue instalment (the same rule that locks new recordings).
 * A batch without its own link falls back to the link of its next scheduled class.
 *
 * @param {number} studentId
 * @returns {Promise<Array<{batchId: number, batchName: string, courseId: number, courseName: string, url: string}>>}
 */
async function listForStudent(studentId) {
  const [enrollments, access] = await Promise.all([
    prisma.enrollment.findMany({
      where: { studentId, accessStatus: "OPEN", status: "ACTIVE", batch: { status: "ACTIVE" } },
      orderBy: { enrolledAt: "desc" },
      select: {
        batch: {
          select: {
            batchId: true,
            batchName: true,
            liveClassUrl: true,
            course: { select: { courseId: true, courseName: true } },
            courseSessions: {
              where: { status: { not: "CANCELLED" }, liveUrl: { not: null }, scheduledEndAt: { gt: new Date() } },
              orderBy: { scheduledStartAt: "asc" },
              take: 1,
              select: { liveUrl: true },
            },
          },
        },
      },
    }),
    paymentAccessService.evaluateStudentAccess(studentId),
  ]);

  return enrollments
    .map(({ batch }) => ({
      batchId: batch.batchId,
      batchName: batch.batchName,
      courseId: batch.course.courseId,
      courseName: batch.course.courseName,
      url: batch.liveClassUrl || batch.courseSessions[0]?.liveUrl || null,
    }))
    .filter((c) => c.url && !access.allowedCutoffDateByBatch[c.batchId]);
}

module.exports = { listForStudent };

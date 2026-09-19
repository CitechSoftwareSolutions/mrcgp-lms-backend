const prisma = require("../config/db");

/** Enrollments that let a student study: still on the course, not suspended */
const STUDYING_STATUSES = ["ACTIVE", "COMPLETED"];

/** The courses a student is enrolled in AND has LMS access to, oldest enrolment first */
async function listOpenCourses(studentId) {
  const enrollments = await prisma.enrollment.findMany({
    where: { studentId, status: { in: STUDYING_STATUSES }, accessStatus: "OPEN" },
    orderBy: { enrolledAt: "asc" },
    select: {
      batch: {
        select: {
          course: {
            select: { courseId: true, courseName: true, description: true, price: true, durationWeeks: true, status: true },
          },
        },
      },
    },
  });

  const seen = new Set();
  const courses = [];
  for (const { batch } of enrollments) {
    const course = batch?.course;
    if (course && !seen.has(course.courseId)) {
      seen.add(course.courseId);
      courses.push(course);
    }
  }
  return courses;
}

/** Does this student have open access to this course (through any of their enrolments)? */
async function hasOpenCourseAccess(studentId, courseId) {
  const found = await prisma.enrollment.findFirst({
    where: {
      studentId,
      status: { in: STUDYING_STATUSES },
      accessStatus: "OPEN",
      batch: { courseId },
    },
    select: { enrollmentId: true },
  });
  return Boolean(found);
}

module.exports = { listOpenCourses, hasOpenCourseAccess };

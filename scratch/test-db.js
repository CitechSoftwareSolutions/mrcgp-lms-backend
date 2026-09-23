const prisma = require("../src/config/db");

async function test() {
  try {
    const userCount = await prisma.user.count();
    const studentCount = await prisma.student.count();
    const courseCount = await prisma.course.count();
    const batchCount = await prisma.batch.count();
    const enrollmentCount = await prisma.enrollment.count();
    const paymentCount = await prisma.payment.count();
    const installmentCount = await prisma.paymentInstallment.count();
    const materialCount = await prisma.lectureMaterial.count();
    const examCount = await prisma.exam.count();
    const assignmentCount = await prisma.assignment.count();
    const submissionCount = await prisma.assignmentSubmission.count();

    console.log({
      userCount,
      studentCount,
      courseCount,
      batchCount,
      enrollmentCount,
      paymentCount,
      installmentCount,
      materialCount,
      examCount,
      assignmentCount,
      submissionCount
    });

    const courses = await prisma.course.findMany({
      include: {
        batches: {
          include: {
            _count: { select: { enrollments: true } }
          }
        }
      }
    });
    console.log("Courses:", JSON.stringify(courses, null, 2));

    const payments = await prisma.payment.findMany({
      take: 5,
      include: {
        enrollment: {
          include: {
            student: { include: { user: true } },
            batch: { include: { course: true } }
          }
        }
      }
    });
    console.log("Recent Payments sample:", JSON.stringify(payments, null, 2));

    process.exit(0);
  } catch (err) {
    console.error("Test DB Error:", err);
    process.exit(1);
  }
}

test();

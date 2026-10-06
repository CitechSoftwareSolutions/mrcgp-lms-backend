const prisma = require("../src/config/db");

async function run() {
  const payments = await prisma.payment.findMany({
    select: { paymentId: true, amount: true, paidAt: true, status: true }
  });
  console.log("PAYMENTS COUNT:", payments.length);
  console.log("PAYMENTS:", payments);

  const students = await prisma.student.findMany({
    select: { studentId: true, createdAt: true }
  });
  console.log("STUDENTS COUNT:", students.length);
  if (students.length > 0) console.log("SAMPLE STUDENT CREATEDAT:", students[0].createdAt);

  const enrollments = await prisma.enrollment.findMany({
    select: { enrollmentId: true, enrolledAt: true }
  });
  console.log("ENROLLMENTS COUNT:", enrollments.length);
  if (enrollments.length > 0) console.log("SAMPLE ENROLLMENT AT:", enrollments[0].enrolledAt);

  await prisma.$disconnect();
}

run().catch(console.error);

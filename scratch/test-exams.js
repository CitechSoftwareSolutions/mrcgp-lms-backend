const prisma = require("../src/config/db");

async function testExamsAndActivities() {
  try {
    const exams = await prisma.exam.findMany({
      include: {
        batch: { include: { course: true } },
        module: true,
        _count: { select: { examAttempts: true, examEligibilities: true } }
      }
    });
    console.log("Exams:", JSON.stringify(exams, null, 2));

    const assignments = await prisma.assignment.findMany({
      include: {
        batch: { include: { course: true } },
        module: true,
        _count: { select: { submissions: true } }
      }
    });
    console.log("Assignments:", JSON.stringify(assignments, null, 2));

    const users = await prisma.user.findMany({
      select: { userId: true, fullName: true, email: true, role: true, status: true, createdAt: true },
      orderBy: { createdAt: "desc" }
    });
    console.log("Users:", JSON.stringify(users, null, 2));

    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

testExamsAndActivities();

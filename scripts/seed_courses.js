const prisma = require("../src/config/db");

const COURSES_TO_SEED = [
  {
    courseId: 1,
    courseName: "MRCGP AKT & SCA Complete Exam Prep",
    description: "Comprehensive preparation course for the MRCGP AKT and SCA exams.",
    price: 50000.00,
    durationWeeks: 12,
    status: "ACTIVE",
    currencyCode: "LKR",
  },
  {
    courseId: 84,
    courseName: "MRCGP International OSCE Course",
    description: "A focused and structured OSCE preparation programme combining examiner-led teaching, realistic practice stations and personalized feedback.",
    price: 40000.00,
    durationWeeks: 20,
    status: "ACTIVE",
    currencyCode: "LKR",
  },
  {
    courseId: 3,
    courseName: "MRCGP International AKT Course",
    description: "A comprehensive, exam-oriented program designed to help doctors master the breadth of knowledge required to pass the AKT.",
    price: 35000.00,
    durationWeeks: 24,
    status: "ACTIVE",
    currencyCode: "LKR",
  },
  {
    courseId: 4,
    courseName: "MRCGP International OSCE + AKT Package",
    description: "Examiner Driven. Marking Grid Focused. Secret of Success. Comprehensive dual-exam preparation package.",
    price: 50000.00,
    durationWeeks: 52,
    status: "ACTIVE",
    currencyCode: "LKR",
  },
  {
    courseId: 5,
    courseName: "MRCGP (INT) Chennai Exam 2026 — Last-Moment Knowledge Refresher",
    description: "Know your cases. Get your success with an experienced examiner. A last-moment OSCE case-summary discussion.",
    price: 15000.00,
    durationWeeks: 2,
    status: "ACTIVE",
    currencyCode: "LKR",
  },
  {
    courseId: 98,
    courseName: "MRCGP Int Model Mock Exam Consultation Videos",
    description: "Examiner-guided mock exam videos by Dr. Malkanthi Galhena — an ideal representation of the original MRCGP Int OSCE exam.",
    price: 10000.00,
    durationWeeks: 4,
    status: "ACTIVE",
    currencyCode: "LKR",
  },
  {
    courseId: 7,
    courseName: "MD (SCREENING) & DFM Exam Preparation",
    description: "Postgraduate medical preparation by Dr. Malkanthi Galhena.",
    price: 35000.00,
    durationWeeks: 24,
    status: "ACTIVE",
    currencyCode: "LKR",
  },
  {
    courseId: 8,
    courseName: "Individual OSCE Training",
    description: "One-to-one training tailored for candidates requiring personalized guidance and intensive examiner feedback.",
    price: 100000.00,
    durationWeeks: 16,
    status: "ACTIVE",
    currencyCode: "LKR",
  },
];

async function seedCourses() {
  console.log("Seeding MRCGP courses into VPS database...");
  for (const c of COURSES_TO_SEED) {
    const upserted = await prisma.course.upsert({
      where: { courseId: c.courseId },
      update: {
        courseName: c.courseName,
        description: c.description,
        price: c.price,
        durationWeeks: c.durationWeeks,
        status: c.status,
        currencyCode: c.currencyCode,
      },
      create: c,
    });
    console.log(`✅ Upserted course: [${upserted.courseId}] ${upserted.courseName}`);
  }
  console.log("All courses successfully seeded!");
}

seedCourses()
  .catch((err) => {
    console.error("❌ Error seeding courses:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

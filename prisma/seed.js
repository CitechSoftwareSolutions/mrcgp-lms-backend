const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
require('dotenv').config();

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

async function main() {
  console.log('Seeding MRCGP LMS Database...');

  // 1. Create Admin User
  const adminUser = await prisma.user.upsert({
    where: { email: 'admin@mrcgplms.com' },
    update: {},
    create: {
      fullName: 'Dr. Sarah Jenkins MRCGP',
      email: 'admin@mrcgplms.com',
      passwordHash: 'hashed_password_placeholder',
      role: 'ADMIN',
      status: 'ACTIVE',
    },
  });

  // 2. Create Student User & Record
  const studentUser = await prisma.user.upsert({
    where: { email: 'student@mrcgplms.com' },
    update: {},
    create: {
      fullName: 'Dr. Alex Rivera',
      email: 'student@mrcgplms.com',
      passwordHash: 'hashed_password_placeholder',
      role: 'STUDENT',
      status: 'ACTIVE',
    },
  });

  const student = await prisma.student.upsert({
    where: { userId: studentUser.userId },
    update: {},
    create: {
      userId: studentUser.userId,
      studentCode: 'STU-2026-001',
    },
  });

  // 3. Create Course
  const course = await prisma.course.upsert({
    where: { courseId: 1 },
    update: {
      courseName: 'MRCGP AKT & SCA Complete Exam Prep',
      description: 'Comprehensive preparation course for the MRCGP AKT and SCA exams.',
      price: 499.99,
      durationWeeks: 12,
      status: 'ACTIVE',
    },
    create: {
      courseId: 1,
      courseName: 'MRCGP AKT & SCA Complete Exam Prep',
      description: 'Comprehensive preparation course for the MRCGP AKT and SCA exams.',
      price: 499.99,
      durationWeeks: 12,
      status: 'ACTIVE',
    },
  });

  // 4. Create Modules
  const modEndo = await prisma.module.upsert({
    where: { moduleId: 101 },
    update: { moduleName: 'Endocrinology & Metabolic Medicine', moduleOrder: 1, status: 'ACTIVE' },
    create: {
      moduleId: 101,
      courseId: course.courseId,
      moduleName: 'Endocrinology & Metabolic Medicine',
      moduleOrder: 1,
      description: 'NICE Guidelines on T2DM, Thyroid, and Adrenal disorders.',
      status: 'ACTIVE',
    },
  });

  const modCardio = await prisma.module.upsert({
    where: { moduleId: 102 },
    update: { moduleName: 'Cardiovascular Health & Hypertension', moduleOrder: 2, status: 'ACTIVE' },
    create: {
      moduleId: 102,
      courseId: course.courseId,
      moduleName: 'Cardiovascular Health & Hypertension',
      moduleOrder: 2,
      description: 'NICE NG136 Hypertension and Heart Failure management.',
      status: 'ACTIVE',
    },
  });

  const modResp = await prisma.module.upsert({
    where: { moduleId: 103 },
    update: { moduleName: 'Respiratory Medicine & BTS Guidelines', moduleOrder: 3, status: 'ACTIVE' },
    create: {
      moduleId: 103,
      courseId: course.courseId,
      moduleName: 'Respiratory Medicine & BTS Guidelines',
      moduleOrder: 3,
      description: 'Asthma, COPD, and Acute Dyspnoea management.',
      status: 'ACTIVE',
    },
  });

  // 5. Seed Question Bank Questions
  const q1 = await prisma.questionBank.create({
    data: {
      courseId: course.courseId,
      moduleId: modEndo.moduleId,
      category: 'modular',
      questionText:
        'A 58-year-old male with a 4-year history of Type 2 Diabetes Mellitus presents for annual review. Clinic BP is 146/92 mmHg. ABPM daytime average is 142/88 mmHg. ACR is normal at 1.8 mg/mmol. According to NICE NG28/NG136, what is the most appropriate first-line pharmacological antihypertensive treatment?',
      questionType: 'MCQ',
      marks: 1.0,
      createdBy: adminUser.userId,
      status: 'ACTIVE',
      options: {
        create: [
          { optionText: 'ACE Inhibitor (e.g. Ramipril 2.5mg daily)', isCorrect: true },
          { optionText: 'Calcium Channel Blocker (e.g. Amlodipine 5mg daily)', isCorrect: false },
          { optionText: 'Thiazide-like Diuretic (e.g. Indapamide 1.5mg MR)', isCorrect: false },
          { optionText: 'Beta-Blocker (e.g. Bisoprolol 2.5mg daily)', isCorrect: false },
        ],
      },
    },
  });

  const q2 = await prisma.questionBank.create({
    data: {
      courseId: course.courseId,
      moduleId: modCardio.moduleId,
      category: 'modular',
      questionText:
        'A 65-year-old female presents with acute pleuritic chest pain and shortness of breath following a 12-hour flight. HR 118 bpm, BP 100/65 mmHg, SpO2 91% on room air. What is the most appropriate immediate action in primary care?',
      questionType: 'MCQ',
      marks: 1.0,
      createdBy: adminUser.userId,
      status: 'ACTIVE',
      options: {
        create: [
          { optionText: 'Urgent 999 Ambulance Transfer to Hospital Emergency Department', isCorrect: true },
          { optionText: 'Start Apixaban 5mg BD and request outpatient CTPA', isCorrect: false },
          { optionText: 'Perform D-Dimer test in clinic and wait for lab results', isCorrect: false },
          { optionText: 'Prescribe Amoxicillin 500mg TDS for 5 days', isCorrect: false },
        ],
      },
    },
  });

  const q3 = await prisma.questionBank.create({
    data: {
      courseId: course.courseId,
      moduleId: null,
      category: 'final',
      questionText:
        'According to NICE NG28 guidelines, what is the target HbA1c level (in mmol/mol) for an adult with T2DM managed by lifestyle advice and Metformin monotherapy?',
      questionType: 'MCQ',
      marks: 1.0,
      createdBy: adminUser.userId,
      status: 'ACTIVE',
      options: {
        create: [
          { optionText: '48 mmol/mol (6.5%)', isCorrect: true },
          { optionText: '53 mmol/mol (7.0%)', isCorrect: false },
          { optionText: '58 mmol/mol (7.5%)', isCorrect: false },
          { optionText: '42 mmol/mol (6.0%)', isCorrect: false },
        ],
      },
    },
  });

  console.log('Seeding completed successfully!');
  console.log({ courseId: course.courseId, studentId: student.studentId, questionsCreated: 3 });
}

main()
  .catch((e) => {
    console.error('Seeding error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

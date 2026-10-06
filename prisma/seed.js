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

  // 4b. Create Batches
  const batchA = await prisma.batch.upsert({
    where: { batchId: 1 },
    update: { batchName: 'Batch A - Fall 2023', status: 'ACTIVE' },
    create: {
      batchId: 1,
      courseId: course.courseId,
      batchName: 'Batch A - Fall 2023',
      startDate: new Date('2023-09-01'),
      endDate: new Date('2023-12-31'),
      capacity: 50,
      accessStatus: 'OPEN',
      status: 'ACTIVE',
    },
  });

  const batchB = await prisma.batch.upsert({
    where: { batchId: 2 },
    update: { batchName: 'Batch B - Spring 2024', status: 'ACTIVE' },
    create: {
      batchId: 2,
      courseId: course.courseId,
      batchName: 'Batch B - Spring 2024',
      startDate: new Date('2024-01-15'),
      endDate: new Date('2024-05-30'),
      capacity: 60,
      accessStatus: 'OPEN',
      status: 'ACTIVE',
    },
  });

  const batchC = await prisma.batch.upsert({
    where: { batchId: 3 },
    update: { batchName: 'Batch C - Winter 2023', status: 'ACTIVE' },
    create: {
      batchId: 3,
      courseId: course.courseId,
      batchName: 'Batch C - Winter 2023',
      startDate: new Date('2023-11-01'),
      endDate: new Date('2024-02-28'),
      capacity: 40,
      accessStatus: 'OPEN',
      status: 'ACTIVE',
    },
  });

  // 4c. Create Initial Lecture Recordings
  const existingRecordings = await prisma.lectureMaterial.count({ where: { materialType: 'VIDEO' } });
  if (existingRecordings === 0) {
    await prisma.lectureMaterial.createMany({
      data: [
        {
          materialId: 1,
          moduleId: modCardio.moduleId,
          batchId: batchA.batchId,
          materialType: 'VIDEO',
          title: 'Hypertension Management Guidelines 2024',
          description: 'A comprehensive review of the 2024 hypertension management guidelines, focusing on first-line pharmacological treatments and lifestyle interventions for Stage 1 and Stage 2 patients.',
          fileUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4',
          thumbnailUrl: 'https://lh3.googleusercontent.com/aida-public/AB6AXuAlOTtkEYjKnPgUbjAxi2n8pYhEq4a9TJTVc4dVhjZMmsw6HZcS-wY8c2gSAthjPPFW9MEs2EcOj_3-ZjfUiYXWKMrtSTcsypNDJ87pp-u2BZNYSjPJ74fCcTFJjeKws4ua7n2HA8nTp-gVCXBXML6w2OrkwNzT4yIDsxE3MPWFPeXZ7UKbLLFghpwR_aZn9X-GVD40uFMRYzsZosvEtuS2aO6mHqIESdv5uAWyxsPNRbw7Op7U_ghI',
          durationSecs: 4500,
          version: 1,
          visibility: 'VISIBLE',
          uploadedBy: adminUser.userId,
          status: 'ACTIVE',
          uploadedAt: new Date('2023-10-12T10:00:00Z'),
        },
        {
          materialId: 2,
          moduleId: modEndo.moduleId,
          batchId: batchB.batchId,
          materialType: 'VIDEO',
          title: 'Neurological Assessment Basics',
          description: 'Step-by-step examination techniques for cranial nerves and peripheral nervous system evaluation in primary care.',
          fileUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4',
          thumbnailUrl: 'https://lh3.googleusercontent.com/aida-public/AB6AXuAN5xXJUNlC4SDJ-GX7eCI1_8NemQGGt34Sj4k3hY6SlINkqMF4uu93DtrQUR0K-POw4-P9DvAoSeearnsTmrhswY23gPGNc4DceSCc7ne-kHlreyNLn-xaHo4jiTHFFNnpu7TpyZezrl5hVXU3rj_MUuiQ2wVOEWkOG0VKkb5cw_Kp9aE8z-SRKTPuDvj0ZA61lpLtiN_5npQfgUGlF5bx8nrAE78Toym0jiNAcRvSw8h7IPZ4Rf4G',
          durationSecs: 2700,
          version: 1,
          visibility: 'HIDDEN',
          uploadedBy: adminUser.userId,
          status: 'INACTIVE',
          uploadedAt: new Date('2023-10-10T14:30:00Z'),
        },
        {
          materialId: 3,
          moduleId: modResp.moduleId,
          batchId: batchA.batchId,
          materialType: 'VIDEO',
          title: 'Pulmonary Function Tests Interpreted',
          description: 'Interpretation of spirometry graphs, reversibility testing, and peak flow charting for asthma vs COPD diagnosis.',
          fileUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
          thumbnailUrl: 'https://lh3.googleusercontent.com/aida-public/AB6AXuCW4WQauh2_mmvgY-y-tf2Ax_V7QDnYirjmAC5Bndn_HuebejIwCjyCDIzFeHUDBQZzxFvKVVKUjr9MuroZyJ_bpm8cWS2hseu0d_HhEDlRHGjpKW07hTKS6YWyouZ8--4Gv4P_AWvFMsA_d2PSd3AlqvhGHl8QACX978YGLZRh0v-GXs-qlVMovRE1syLXHjSeVCTAx9mAZ9HV7v5a1JOe-FeVlXGA4swORsc_N7mjnzrFF7erUGpM',
          durationSecs: 3480,
          version: 1,
          visibility: 'VISIBLE',
          uploadedBy: adminUser.userId,
          status: 'ACTIVE',
          uploadedAt: new Date('2023-10-05T09:15:00Z'),
        },
        {
          materialId: 4,
          moduleId: modEndo.moduleId,
          batchId: batchC.batchId,
          materialType: 'VIDEO',
          title: 'GI Tract Pathology Overview',
          description: 'High-yield gastroenterology cases including IBD management and red flag symptoms for urgent referral.',
          fileUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4',
          thumbnailUrl: 'https://lh3.googleusercontent.com/aida-public/AB6AXuBU2kVLQmBfaVkClpt1HuWOFR4IJwewBiFCWrWsPZ0qSpuBUs9JrjYzQNV9iPYIfj1UjLsLiFzNTH5c5-8InBjp6_f6AU27Gnymy4rJlJDO9cujjajWsxcqE6f7AEtiLSoCTet1WixYp6vLLVAoseA_GYWV1P2tnNt7p-z5Mf7z-j7q3ykhz0Su5wqLm36ZdiP8eJrJ1E9wn8Zu2Talmr2ymE-qMXdJEvwWUM5ZQ_mlv3PJ58tV_yXe',
          durationSecs: 5400,
          version: 1,
          visibility: 'VISIBLE',
          uploadedBy: adminUser.userId,
          status: 'ACTIVE',
          uploadedAt: new Date('2023-09-28T11:45:00Z'),
        },
      ],
    });
  }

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
      explanation:
        'According to NICE NG28 and NG136, adults with Type 2 Diabetes of any age or ethnicity should be started on an ACE inhibitor (or ARB) as first-line antihypertensive therapy to provide renoprotection and cardiovascular risk reduction.',
      options: {
        create: [
          {
            optionText: 'ACE Inhibitor (e.g. Ramipril 2.5mg daily)',
            isCorrect: true,
            explanation:
              'Correct. An ACE inhibitor (such as Ramipril) is recommended by NICE guidelines as first-line antihypertensive treatment for all patients with Type 2 Diabetes due to its proven renoprotective and cardiovascular benefits.',
          },
          {
            optionText: 'Calcium Channel Blocker (e.g. Amlodipine 5mg daily)',
            isCorrect: false,
            explanation:
              'Incorrect. Calcium Channel Blockers are first-line for patients without diabetes who are aged 55 or older or of Black African/African-Caribbean descent. In Type 2 Diabetes, an ACEi or ARB is preferred first-line.',
          },
          {
            optionText: 'Thiazide-like Diuretic (e.g. Indapamide 1.5mg MR)',
            isCorrect: false,
            explanation:
              'Incorrect. Thiazide-like diuretics are recommended at Step 3 (or Step 2 in combination with CCB/ACEi) in hypertension management, not as first-line monotherapy in Type 2 Diabetes.',
          },
          {
            optionText: 'Beta-Blocker (e.g. Bisoprolol 2.5mg daily)',
            isCorrect: false,
            explanation:
              'Incorrect. Beta-blockers are not first-line for uncomplicated essential hypertension in Type 2 Diabetes as they can impair glycemic control and are less effective at stroke prevention than ACE inhibitors.',
          },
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
      explanation:
        'This patient has high-risk features of life-threatening Pulmonary Embolism (hypoxia SpO2 91%, tachycardia HR 118, hypotension BP 100/65 following prolonged travel). NICE NG158 mandates immediate emergency transfer via 999 ambulance.',
      options: {
        create: [
          {
            optionText: 'Urgent 999 Ambulance Transfer to Hospital Emergency Department',
            isCorrect: true,
            explanation:
              'Correct. Immediate 999 emergency transfer is crucial because the patient demonstrates haemodynamic instability and hypoxaemia indicative of a high-risk pulmonary embolism.',
          },
          {
            optionText: 'Start Apixaban 5mg BD and request outpatient CTPA',
            isCorrect: false,
            explanation:
              'Incorrect. Outpatient management is unsafe because the patient is hypoxic (SpO2 91%) and tachycardic/hypotensive, requiring immediate inpatient resuscitation and emergency imaging.',
          },
          {
            optionText: 'Perform D-Dimer test in clinic and wait for lab results',
            isCorrect: false,
            explanation:
              'Incorrect. In a patient with a high clinical probability of PE and unstable vital signs, waiting for a primary care D-dimer delays emergency interventions and is contraindicated by NICE NG158.',
          },
          {
            optionText: 'Prescribe Amoxicillin 500mg TDS for 5 days',
            isCorrect: false,
            explanation:
              'Incorrect. The clinical presentation following a long-haul flight strongly indicates acute pulmonary thromboembolism rather than acute bacterial pneumonia; prescribing antibiotics without hospital transfer is hazardous.',
          },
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
      explanation:
        'NICE NG28 sets a target HbA1c of 48 mmol/mol (6.5%) for adults with Type 2 Diabetes managed by lifestyle and diet, or by lifestyle advice combined with a single drug that does not cause hypoglycaemia (such as Metformin).',
      options: {
        create: [
          {
            optionText: '48 mmol/mol (6.5%)',
            isCorrect: true,
            explanation:
              'Correct. 48 mmol/mol (6.5%) is the standard NICE target for patients on lifestyle alone or monotherapy with a non-hypoglycaemic agent like Metformin.',
          },
          {
            optionText: '53 mmol/mol (7.0%)',
            isCorrect: false,
            explanation:
              'Incorrect. 53 mmol/mol (7.0%) is the target for patients on a drug associated with hypoglycaemia (e.g. a Sulfonylurea) or dual therapy when initial intensification is required.',
          },
          {
            optionText: '58 mmol/mol (7.5%)',
            isCorrect: false,
            explanation:
              'Incorrect. 58 mmol/mol (7.5%) is the threshold at which treatment intensification is recommended if the patient was aiming for 48 mmol/mol, but it is not the target itself.',
          },
          {
            optionText: '42 mmol/mol (6.0%)',
            isCorrect: false,
            explanation:
              'Incorrect. 42 mmol/mol (6.0%) represents the upper limit of normal non-diabetic HbA1c, and aiming for this level in T2DM pharmacotherapy increases risks without added benefit.',
          },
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

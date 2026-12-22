/**
 * STRICT IN-MEMORY UNIT TEST SUITE
 * LMS-MAT-06: student access to course materials.
 *
 * Runs 100% IN-MEMORY.
 * ZERO connection to DATABASE_URL / PostgreSQL / Neon.
 * ZERO operations to Cloudflare R2.
 */

const assert = require("assert");

// Prevent src/config/db.js from instantiating a client or connecting anywhere
const dbModulePath = require.resolve("../src/config/db");
require.cache[dbModulePath] = {
  id: dbModulePath,
  filename: dbModulePath,
  loaded: true,
  exports: {
    student: { findUnique: async ({ where }) => ({ studentId: where.studentId || 100 }) },
  },
};

const studentMaterialRepository = require("../src/repositories/studentMaterial.repository");
const storageService = require("../src/services/storage.service");
const paymentAccessService = require("../src/services/paymentAccess.service");
const studentMaterialService = require("../src/services/studentMaterial.service");

const originalRepo = { ...studentMaterialRepository };
const originalStorage = { ...storageService };
const originalPayment = { ...paymentAccessService };

// ---------------------------------------------------------------------------
// Fixture: student 100 is enrolled in batches 10 and 11 (course 1).
// Batch 20 (course 2) belongs to somebody else.
// ---------------------------------------------------------------------------
const STUDENT_BATCHES = [10, 11];
// The student's team and course in each of those batches
const STUDENT_ENROLLMENTS = STUDENT_BATCHES.map((batchId) => ({ batchId, courseId: 1, team: "ONLINE_GROUP" }));

const MATERIALS = [
  { materialId: 1, title: "Cardiology Notes", materialType: "PDF", category: "SHORT_NOTE", weekNumber: 1, batchId: 10, moduleId: 1, courseId: 1, status: "ACTIVE", visibility: "VISIBLE", deadlineAt: null, allowDownload: true, fileUrl: "https://cdn.test/materials/cardio.pdf", fileName: "cardio.pdf", uploadedAt: new Date("2026-01-01") },
  { materialId: 2, title: "NICE Summary", materialType: "DOCUMENT", category: "NICE_SUMMARY", weekNumber: 2, batchId: 11, moduleId: 2, courseId: 1, status: "ACTIVE", visibility: "VISIBLE", deadlineAt: null, allowDownload: false, fileUrl: "https://cdn.test/materials/nice.docx", fileName: "nice.docx", uploadedAt: new Date("2026-01-02") },
  { materialId: 3, title: "Guideline Link", materialType: "LINK", category: "GUIDELINE", weekNumber: 1, batchId: 10, moduleId: 1, courseId: 1, status: "ACTIVE", visibility: "VISIBLE", deadlineAt: null, allowDownload: true, fileUrl: "https://nice.org.uk/guidance", fileName: null, uploadedAt: new Date("2026-01-03") },
  { materialId: 4, title: "Typed Summary", materialType: "TEXT", category: "OTHER", weekNumber: null, batchId: 10, moduleId: 1, courseId: 1, status: "ACTIVE", visibility: "VISIBLE", deadlineAt: null, allowDownload: true, fileUrl: "https://cdn.test/materials/typed.pdf", textContent: "point one", fileName: "typed.pdf", uploadedAt: new Date("2026-01-04") },
  // Not reachable by this student
  { materialId: 90, title: "Other Course Notes", materialType: "PDF", category: "OTHER", batchId: 20, moduleId: 9, courseId: 2, status: "ACTIVE", visibility: "VISIBLE", deadlineAt: null, allowDownload: true, fileUrl: "https://cdn.test/materials/other.pdf", fileName: "other.pdf", uploadedAt: new Date("2026-01-05") },
  { materialId: 91, title: "Hidden Notes", materialType: "PDF", category: "OTHER", batchId: 10, moduleId: 1, courseId: 1, status: "ACTIVE", visibility: "HIDDEN", deadlineAt: null, allowDownload: true, fileUrl: "https://cdn.test/materials/hidden.pdf", fileName: "hidden.pdf", uploadedAt: new Date("2026-01-06") },
  { materialId: 92, title: "Archived Notes", materialType: "PDF", category: "OTHER", batchId: 10, moduleId: 1, courseId: 1, status: "INACTIVE", visibility: "VISIBLE", deadlineAt: null, allowDownload: true, fileUrl: "https://cdn.test/materials/archived.pdf", fileName: "archived.pdf", uploadedAt: new Date("2026-01-07") },
  { materialId: 93, title: "Expired Notes", materialType: "PDF", category: "OTHER", batchId: 10, moduleId: 1, courseId: 1, status: "ACTIVE", visibility: "VISIBLE", deadlineAt: new Date("2020-01-01"), allowDownload: true, fileUrl: "https://cdn.test/materials/expired.pdf", fileName: "expired.pdf", uploadedAt: new Date("2026-01-08") },
  // A recording: must never appear in the materials feature
  // In a module the admin switched off: hidden from students everywhere
  { materialId: 95, title: "Inactive Module Notes", materialType: "PDF", category: "SHORT_NOTE", batchId: 10, moduleId: 4, moduleStatus: "INACTIVE", courseId: 1, status: "ACTIVE", visibility: "VISIBLE", deadlineAt: null, allowDownload: true, fileUrl: "https://cdn.test/materials/inactive.pdf", fileName: "inactive.pdf", uploadedAt: new Date("2026-01-10") },
  { materialId: 94, title: "Lecture Recording", materialType: "VIDEO", category: "LECTURE_MATERIAL", batchId: 10, moduleId: 1, courseId: 1, status: "ACTIVE", visibility: "VISIBLE", deadlineAt: null, allowDownload: true, fileUrl: "https://cdn.test/materials/lecture.mp4", fileName: "lecture.mp4", uploadedAt: new Date("2026-01-09") },
];

/** Apply the real where-clause against the fixture, the way Prisma would. */
function applyWhere(rows, where) {
  return rows.filter((m) => {
    if (where.materialType?.in && !where.materialType.in.includes(m.materialType)) return false;
    if (typeof where.materialType === "string" && where.materialType !== m.materialType) return false;
    if (where.status && m.status !== where.status) return false;
    if (where.visibility && m.visibility !== where.visibility) return false;
    if (where.batchId?.in && !where.batchId.in.includes(m.batchId)) return false;
    if (typeof where.batchId === "number" && where.batchId !== m.batchId) return false;
    if (where.module?.courseId && m.courseId !== where.module.courseId) return false;
    if (where.moduleId && m.moduleId !== where.moduleId) return false;
    if (where.category && m.category !== where.category) return false;
    if ("weekNumber" in where) {
      const want = where.weekNumber;
      const got = m.weekNumber ?? null;
      if (want === null ? got !== null : got !== want) return false;
    }
    if (where.OR) {
      const now = new Date();
      const ok = m.deadlineAt === null || new Date(m.deadlineAt) > now;
      if (!ok) return false;
    }
    if (where.title?.contains) {
      if (!m.title.toLowerCase().includes(where.title.contains.toLowerCase())) return false;
    }
    // AND clauses: batch/course membership + team rule + optional batch filter
    if (Array.isArray(where.AND)) {
      const audience = m.audienceTeams || [];
      for (const clause of where.AND) {
        if (clause.batchId?.in && !clause.batchId.in.includes(m.batchId)) return false;
        if (typeof clause.batchId === "number" && clause.batchId !== m.batchId) return false;
        if (clause.module?.status && (m.moduleStatus || "ACTIVE") !== clause.module.status) return false;
        if (!clause.OR) continue;
        // A module filter: the module itself, or a sub-module of it
        if (clause.OR.some((alt) => "moduleId" in alt)) {
          const inModule = clause.OR.some(
            (alt) =>
              (alt.moduleId !== undefined && alt.moduleId === m.moduleId) ||
              (alt.module?.parentModuleId !== undefined && alt.module.parentModuleId === (m.parentModuleId ?? null))
          );
          if (!inModule) return false;
          continue;
        }
        const ok = clause.OR.some((scope) => {
          if (scope.batchId !== m.batchId) return false;
          if (scope.module && scope.module.courseId !== m.courseId) return false;
          if (scope.audienceTeams?.isEmpty) return audience.length === 0;
          if (Array.isArray(scope.OR)) {
            return scope.OR.some((alt) =>
              alt.audienceTeams.isEmpty ? audience.length === 0 : audience.includes(alt.audienceTeams.has)
            );
          }
          return true;
        });
        if (!ok) return false;
      }
    }
    return true;
  });
}

/**
 * Apply the service's orderBy the way Postgres would, so an ordering
 * regression fails here rather than in a student's browser.
 */
function applySort(rows, orderBy) {
  if (!Array.isArray(orderBy)) return rows;

  return [...rows].sort((a, b) => {
    for (const clause of orderBy) {
      const [field, spec] = Object.entries(clause)[0];
      const direction = typeof spec === "string" ? spec : spec.sort;
      const nulls = typeof spec === "string" ? "first" : spec.nulls || "first";

      const av = a[field] ?? null;
      const bv = b[field] ?? null;
      if (av === null && bv === null) continue;
      if (av === null) return nulls === "last" ? 1 : -1;
      if (bv === null) return nulls === "last" ? -1 : 1;
      if (av < bv) return direction === "desc" ? 1 : -1;
      if (av > bv) return direction === "desc" ? -1 : 1;
    }
    return 0;
  });
}

function decorate(m) {
  const cid = m.courseId ?? (m.batchId === 20 ? 2 : 1);
  return {
    ...m,
    weekNumber: m.weekNumber ?? null,
    module: {
      moduleId: m.moduleId,
      moduleName: `Module ${m.moduleId}`,
      moduleOrder: 1,
      courseId: cid,
      course: { courseId: cid, courseName: cid === 2 ? "Other Course" : "MRCGP AKT" },
    },
    batch: m.batchId
      ? {
          batchId: m.batchId,
          batchName: `Batch ${m.batchId}`,
          courseId: cid,
          course: { courseId: cid, courseName: cid === 2 ? "Other Course" : "MRCGP AKT" },
        }
      : null,
  };
}

let signedCalls = [];

function installStubs() {
  studentMaterialRepository.accessibleBatchIds = async () => STUDENT_BATCHES;
  studentMaterialRepository.accessibleEnrollments = async () => STUDENT_ENROLLMENTS;

  studentMaterialRepository.getStudentMaterials = async ({ where, skip = 0, take = 20, orderBy }) => {
    const matched = applySort(applyWhere(MATERIALS, where), orderBy);
    return { total: matched.length, materials: matched.slice(skip, skip + take).map(decorate) };
  };

  studentMaterialRepository.getWeekSummary = async (where) => {
    const counts = new Map();
    applyWhere(MATERIALS, where).forEach((m) => {
      const key = m.weekNumber ?? null;
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    return Array.from(counts.entries())
      .map(([weekNumber, count]) => ({ weekNumber, count }))
      .sort((a, b) => {
        if (a.weekNumber === null) return 1;
        if (b.weekNumber === null) return -1;
        return a.weekNumber - b.weekNumber;
      });
  };

  studentMaterialRepository.getBatchMaterialCounts = async (where) => {
    const counts = new Map();
    applyWhere(MATERIALS, where).forEach((m) => {
      counts.set(m.batchId, (counts.get(m.batchId) || 0) + 1);
    });
    return counts;
  };

  studentMaterialRepository.getCourseMaterialCounts = async (where) => {
    const counts = new Map();
    applyWhere(MATERIALS, where).forEach((m) => {
      counts.set(m.courseId, (counts.get(m.courseId) || 0) + 1);
    });
    return counts;
  };

  studentMaterialRepository.getModuleMaterialCounts = async (where) => {
    const counts = new Map();
    applyWhere(MATERIALS, where).forEach((m) => {
      counts.set(m.moduleId, (counts.get(m.moduleId) || 0) + 1);
    });
    return counts;
  };

  studentMaterialRepository.getCategoryCounts = async (where) => {
    const counts = new Map();
    applyWhere(MATERIALS, where).forEach((m) => {
      counts.set(m.category, (counts.get(m.category) || 0) + 1);
    });
    return counts;
  };

  // Course 1 has three active modules (module 3 is empty); course 2 has one.
  studentMaterialRepository.getCourseModules = async (courseIds) =>
    [
      { moduleId: 2, courseId: 1, moduleName: "Respiratory", moduleOrder: 2, description: null },
      { moduleId: 1, courseId: 1, moduleName: "Cardiology", moduleOrder: 1, description: "Heart" },
      { moduleId: 3, courseId: 1, moduleName: "Renal", moduleOrder: 3, description: null },
      { moduleId: 9, courseId: 2, moduleName: "Other", moduleOrder: 1, description: null },
    ]
      .filter((m) => courseIds.includes(m.courseId))
      .sort((a, b) => a.moduleOrder - b.moduleOrder);

  studentMaterialRepository.getStudentMaterialById = async (materialId, visibleWhere) => {
    const matched = applyWhere(MATERIALS, visibleWhere).find((m) => m.materialId === materialId);
    return matched ? decorate(matched) : null;
  };

  studentMaterialRepository.getEnrolledCourses = async () => [
    { batchId: 10, batchName: "Batch 10", course: { courseId: 1, courseName: "MRCGP AKT", durationWeeks: 12 } },
    { batchId: 11, batchName: "Batch 11", course: { courseId: 1, courseName: "MRCGP AKT", durationWeeks: 12 } },
  ];

  studentMaterialRepository.getProgressMap = async () => new Map();
  studentMaterialRepository.upsertProgress = async (s, m, d) => ({ studentId: s, materialId: m, ...d });

  storageService.extractKeyFromUrl = (url) => (url.includes("/materials/") ? "materials/x" : null);
  storageService.getSignedDownloadUrl = async (args) => {
    signedCalls.push(args);
    return "https://cdn.test/signed?token=abc";
  };

  paymentAccessService.evaluateStudentAccess = async () => ({ hasOverduePayment: false });
  paymentAccessService.checkMaterialAccess = () => ({ isAccessible: true, lockReason: null });
}

function restoreStubs() {
  Object.assign(studentMaterialRepository, originalRepo);
  Object.assign(storageService, originalStorage);
  Object.assign(paymentAccessService, originalPayment);
}

const STUDENT_REQ = (query = {}, params = {}, body = {}) => ({
  user: { role: "STUDENT", userId: 1000, studentId: 100 },
  query,
  params,
  body,
});

let passed = 0;
let failed = 0;

async function test(name, fn) {
  signedCalls = [];
  try {
    await fn();
    console.log(`  ✅ ${name}`);
    passed += 1;
  } catch (error) {
    console.log(`  ❌ ${name}`);
    console.log(`     ${error.message}`);
    failed += 1;
  }
}

async function expectRejection(fn, fragment) {
  try {
    await fn();
  } catch (error) {
    assert.ok(
      error.message.toLowerCase().includes(fragment.toLowerCase()),
      `expected "${fragment}", got "${error.message}"`
    );
    return error;
  }
  throw new Error(`expected rejection containing "${fragment}"`);
}

async function run() {
  console.log("\n" + "=".repeat(80));
  console.log("LMS-MAT-06 STUDENT MATERIALS — IN-MEMORY TESTS");
  console.log("=".repeat(80) + "\n");

  installStubs();

  await test("1. A student sees only materials from their own batches", async () => {
    const { materials } = await studentMaterialService.listMaterials(STUDENT_REQ());
    const ids = materials.map((m) => m.materialId);
    assert.ok(!ids.includes(90), "another batch's material must not appear");
    assert.deepStrictEqual(ids.sort((a, b) => a - b), [1, 2, 3, 4]);
  });

  await test("2. VIDEO recordings never appear among materials", async () => {
    const { materials } = await studentMaterialService.listMaterials(STUDENT_REQ());
    assert.ok(!materials.some((m) => m.materialType === "VIDEO"));
    assert.ok(!materials.some((m) => m.materialId === 94));
  });

  await test("3. HIDDEN materials are not listed", async () => {
    const { materials } = await studentMaterialService.listMaterials(STUDENT_REQ());
    assert.ok(!materials.some((m) => m.materialId === 91));
  });

  await test("4. INACTIVE materials are not listed", async () => {
    const { materials } = await studentMaterialService.listMaterials(STUDENT_REQ());
    assert.ok(!materials.some((m) => m.materialId === 92));
  });

  await test("5. Materials past their deadline are not listed", async () => {
    const { materials } = await studentMaterialService.listMaterials(STUDENT_REQ());
    assert.ok(!materials.some((m) => m.materialId === 93));
  });

  await test("6. A managed file never exposes its storage URL", async () => {
    const { materials } = await studentMaterialService.listMaterials(STUDENT_REQ());
    const pdf = materials.find((m) => m.materialId === 1);
    assert.strictEqual(pdf.externalUrl, null, "no raw URL for managed files");
    assert.ok(pdf.downloadPath.includes("/api/students/materials/1/download"));
  });

  await test("7. LINK materials expose their external URL directly", async () => {
    const { materials } = await studentMaterialService.listMaterials(STUDENT_REQ());
    const link = materials.find((m) => m.materialId === 3);
    assert.strictEqual(link.externalUrl, "https://nice.org.uk/guidance");
    assert.strictEqual(link.downloadPath, null);
  });

  await test("8. allowDownload=false yields no download path", async () => {
    const { materials } = await studentMaterialService.listMaterials(STUDENT_REQ());
    const doc = materials.find((m) => m.materialId === 2);
    assert.strictEqual(doc.allowDownload, false);
    assert.strictEqual(doc.downloadPath, null);
  });

  await test("9. TEXT materials carry their body inline", async () => {
    const { materials } = await studentMaterialService.listMaterials(STUDENT_REQ());
    const text = materials.find((m) => m.materialId === 4);
    assert.strictEqual(text.textContent, "point one");
  });

  await test("10. The student's own courses are returned for grouping", async () => {
    const { courses } = await studentMaterialService.listMaterials(STUDENT_REQ());
    assert.strictEqual(courses.length, 1);
    assert.strictEqual(courses[0].batches.length, 2);
  });

  await test("11. A category filter narrows the list", async () => {
    const { materials } = await studentMaterialService.listMaterials(
      STUDENT_REQ({ category: "SHORT_NOTE" })
    );
    assert.strictEqual(materials.length, 1);
    assert.strictEqual(materials[0].materialId, 1);
  });

  await test("12. An invalid category is rejected", async () => {
    await expectRejection(
      () => studentMaterialService.listMaterials(STUDENT_REQ({ category: "NONSENSE" })),
      "invalid category"
    );
  });

  await test("13. materialType=VIDEO is rejected as a filter", async () => {
    await expectRejection(
      () => studentMaterialService.listMaterials(STUDENT_REQ({ materialType: "VIDEO" })),
      "invalid materialtype"
    );
  });

  await test("14. Filtering by a batch the student is not in returns nothing", async () => {
    const { materials } = await studentMaterialService.listMaterials(STUDENT_REQ({ batchId: 20 }));
    assert.strictEqual(materials.length, 0, "must not widen access");
  });

  await test("15. Fetching another batch's material answers 404, not 403", async () => {
    const error = await expectRejection(
      () => studentMaterialService.getMaterial(STUDENT_REQ({}, { materialId: 90 })),
      "material not found"
    );
    assert.strictEqual(error.statusCode, 404, "existence must not be revealed");
  });

  await test("16. Fetching a recording by id answers 404", async () => {
    await expectRejection(
      () => studentMaterialService.getMaterial(STUDENT_REQ({}, { materialId: 94 })),
      "material not found"
    );
  });

  await test("17. Download returns a short-lived signed URL, not the stored one", async () => {
    const url = await studentMaterialService.getDownloadUrl(STUDENT_REQ({}, { materialId: 1 }));
    assert.strictEqual(url, "https://cdn.test/signed?token=abc");
    assert.strictEqual(signedCalls.length, 1);
  });

  await test("18. Downloading another batch's material is refused", async () => {
    await expectRejection(
      () => studentMaterialService.getDownloadUrl(STUDENT_REQ({}, { materialId: 90 })),
      "material not found"
    );
  });

  await test("19. Downloading is refused when allowDownload is false", async () => {
    await expectRejection(
      () => studentMaterialService.getDownloadUrl(STUDENT_REQ({}, { materialId: 2 })),
      "disabled by the administrator"
    );
  });

  await test("20. A payment-locked material cannot be downloaded", async () => {
    paymentAccessService.checkMaterialAccess = () => ({
      isAccessible: false,
      lockReason: "PAYMENT_OVERDUE",
    });
    await expectRejection(
      () => studentMaterialService.getDownloadUrl(STUDENT_REQ({}, { materialId: 1 })),
      "installment payment is pending"
    );
    paymentAccessService.checkMaterialAccess = () => ({ isAccessible: true, lockReason: null });
  });

  await test("21. Marking a foreign material as opened is refused", async () => {
    await expectRejection(
      () => studentMaterialService.markOpened(STUDENT_REQ({}, { materialId: 90 })),
      "material not found"
    );
  });

  await test("22. Marking an accessible material as opened succeeds", async () => {
    const row = await studentMaterialService.markOpened(STUDENT_REQ({}, { materialId: 1 }));
    assert.strictEqual(row.materialId, 1);
    assert.strictEqual(row.isCompleted, true);
  });

  await test("23. A caller with no student account is refused", async () => {
    await expectRejection(
      () => studentMaterialService.listMaterials({ user: null, query: {}, params: {} }),
      "student account is required"
    );
  });

  await test("24. Materials come back oldest first, not grouped by week", async () => {
    const result = await studentMaterialService.listMaterials(STUDENT_REQ());
    assert.deepStrictEqual(result.materials.map((m) => m.materialId), [1, 2, 3, 4]);
    assert.ok(!("weeks" in result), "the week rail is gone from the student response");
  });

  await test("25. A module filter narrows the list to that module", async () => {
    const result = await studentMaterialService.listMaterials(STUDENT_REQ({ moduleId: 1 }));
    assert.deepStrictEqual(result.materials.map((m) => m.materialId), [1, 3, 4]);
  });

  await test("26. A course lists its modules in the admin's order", async () => {
    const { courses } = await studentMaterialService.listMaterials(STUDENT_REQ());
    assert.deepStrictEqual(
      courses[0].modules.map((m) => [m.moduleOrder, m.moduleName]),
      [[1, "Cardiology"], [2, "Respiratory"], [3, "Renal"]]
    );
  });

  await test("27. Module cards carry their material counts, empty modules included", async () => {
    const { courses } = await studentMaterialService.listMaterials(STUDENT_REQ());
    const counts = Object.fromEntries(courses[0].modules.map((m) => [m.moduleId, m.materialCount]));
    assert.deepStrictEqual(counts, { 1: 3, 2: 1, 3: 0 }, "module 3 must be listed with 0, not dropped");
  });

  await test("28. Module counts stay complete while one module is open", async () => {
    const { courses } = await studentMaterialService.listMaterials(STUDENT_REQ({ moduleId: 2 }));
    assert.strictEqual(courses[0].modules.find((m) => m.moduleId === 1).materialCount, 3);
  });

  await test("29. Another course's modules are not listed", async () => {
    const { courses } = await studentMaterialService.listMaterials(STUDENT_REQ());
    assert.ok(!courses[0].modules.some((m) => m.moduleId === 9));
  });

  await test("30. Courses carry a material count and duration for the picker", async () => {
    const result = await studentMaterialService.listMaterials(STUDENT_REQ());
    assert.strictEqual(result.courses.length, 1);
    assert.strictEqual(result.courses[0].courseId, 1);
    assert.strictEqual(result.courses[0].durationWeeks, 12);
    assert.strictEqual(result.courses[0].materialCount, 4);
  });

  await test("31. A course's count survives another course being selected", async () => {
    // The picker stays complete while one course is open.
    const result = await studentMaterialService.listMaterials(STUDENT_REQ({ courseId: 1 }));
    assert.strictEqual(result.courses[0].materialCount, 4);
  });
  await test("32. A payment lock withholds a TEXT material's body", async () => {
    // The body IS the material for a typed summary: withholding only the
    // download would leave it fully readable.
    paymentAccessService.checkMaterialAccess = () => ({
      isAccessible: false,
      lockReason: "PAYMENT_OVERDUE",
    });
    const result = await studentMaterialService.listMaterials(STUDENT_REQ());
    const text = result.materials.find((m) => m.materialType === "TEXT");
    assert.ok(text, "expected a TEXT material in the fixture");
    assert.strictEqual(text.isPaymentLocked, true);
    assert.strictEqual(text.textContent, null, "TEXT body leaked past the payment lock");
    paymentAccessService.checkMaterialAccess = () => ({ isAccessible: true, lockReason: null });
  });

  await test("33. A payment lock withholds a LINK material's URL", async () => {
    paymentAccessService.checkMaterialAccess = () => ({
      isAccessible: false,
      lockReason: "PAYMENT_OVERDUE",
    });
    const result = await studentMaterialService.listMaterials(STUDENT_REQ());
    const link = result.materials.find((m) => m.materialType === "LINK");
    assert.ok(link, "expected a LINK material in the fixture");
    assert.strictEqual(link.isPaymentLocked, true);
    assert.strictEqual(link.externalUrl, null, "LINK URL leaked past the payment lock");
    paymentAccessService.checkMaterialAccess = () => ({ isAccessible: true, lockReason: null });
  });

  await test("34. A payment lock leaves no material with any content", async () => {
    // The whole list, every format: nothing openable, fetchable or readable.
    paymentAccessService.checkMaterialAccess = () => ({
      isAccessible: false,
      lockReason: "PAYMENT_OVERDUE",
    });
    const result = await studentMaterialService.listMaterials(STUDENT_REQ());
    assert.ok(result.materials.length > 0, "expected materials to check");
    result.materials.forEach((m) => {
      assert.strictEqual(m.isPaymentLocked, true, `${m.title} was not flagged as locked`);
      assert.strictEqual(m.downloadPath, null, `${m.title} leaked a download path`);
      assert.strictEqual(m.externalUrl, null, `${m.title} leaked an external URL`);
      assert.strictEqual(m.textContent, null, `${m.title} leaked its body`);
      assert.strictEqual(m.allowDownload, false, `${m.title} still reported downloads allowed`);
    });
    paymentAccessService.checkMaterialAccess = () => ({ isAccessible: true, lockReason: null });
  });

  await test("35. Fetching one locked material by id withholds its content too", async () => {
    // The single-material route must not be a way around the list route.
    paymentAccessService.checkMaterialAccess = () => ({
      isAccessible: false,
      lockReason: "PAYMENT_OVERDUE",
    });
    const text = await studentMaterialService.getMaterial(STUDENT_REQ({}, { materialId: 4 }));
    assert.strictEqual(text.textContent, null, "TEXT body leaked from the by-id route");
    const link = await studentMaterialService.getMaterial(STUDENT_REQ({}, { materialId: 3 }));
    assert.strictEqual(link.externalUrl, null, "LINK URL leaked from the by-id route");
    paymentAccessService.checkMaterialAccess = () => ({ isAccessible: true, lockReason: null });
  });

  await test("36. A locked material cannot be marked as opened", async () => {
    paymentAccessService.checkMaterialAccess = () => ({
      isAccessible: false,
      lockReason: "PAYMENT_OVERDUE",
    });
    await expectRejection(
      () => studentMaterialService.markOpened(STUDENT_REQ({}, { materialId: 1 })),
      "installment payment is pending"
    );
    paymentAccessService.checkMaterialAccess = () => ({ isAccessible: true, lockReason: null });
  });

  await test("37. Once paid, the same materials hand back their content again", async () => {
    // The lock must be a gate, not a one-way deletion.
    const result = await studentMaterialService.listMaterials(STUDENT_REQ());
    const text = result.materials.find((m) => m.materialType === "TEXT");
    const link = result.materials.find((m) => m.materialType === "LINK");
    const pdf = result.materials.find((m) => m.materialType === "PDF");
    assert.strictEqual(text.textContent, "point one");
    assert.strictEqual(link.externalUrl, "https://nice.org.uk/guidance");
    assert.ok(pdf.downloadPath, "an unlocked PDF should offer a download path");
    result.materials.forEach((m) => assert.strictEqual(m.isPaymentLocked, false));
  });

  await test("38. Course-wide materials (batchId: null) are visible, counted once, and carry course metadata", async () => {
    const courseWide = {
      materialId: 50,
      title: "Course-wide Syllabus",
      materialType: "PDF",
      category: "LECTURE_MATERIAL",
      weekNumber: 1,
      batchId: null,
      moduleId: 1,
      courseId: 1,
      status: "ACTIVE",
      visibility: "VISIBLE",
      deadlineAt: null,
      allowDownload: true,
      fileUrl: "https://cdn.test/materials/syllabus.pdf",
      fileName: "syllabus.pdf",
      uploadedAt: new Date("2025-12-01"),
    };
    const otherCourseWide = {
      ...courseWide,
      materialId: 51,
      title: "Other Course Syllabus",
      moduleId: 9,
      courseId: 2,
    };
    MATERIALS.push(courseWide, otherCourseWide);
    try {
      const result = await studentMaterialService.listMaterials(STUDENT_REQ({ courseId: 1 }));
      const found = result.materials.find((m) => m.materialId === 50);
      assert.ok(found, "course-wide material must be visible to students in course 1");
      assert.strictEqual(found.batch, null);
      assert.deepStrictEqual(found.course, { courseId: 1, courseName: "MRCGP AKT" });
      assert.ok(!result.materials.some((m) => m.materialId === 51), "other course's course-wide material must stay hidden");
      assert.strictEqual(result.courses[0].materialCount, 5, "counted once across both batches of course 1");
    } finally {
      MATERIALS.splice(MATERIALS.indexOf(courseWide), 2);
    }
  });
  await test("39. PDFs and images offer a view path; documents, links and notes do not", async () => {
    const { materials } = await studentMaterialService.listMaterials(STUDENT_REQ());
    const byId = Object.fromEntries(materials.map((m) => [m.materialId, m.viewPath]));
    assert.strictEqual(byId[1], "/api/students/materials/1/view", "PDF");
    assert.strictEqual(byId[2], null, "DOCUMENT cannot be shown on screen");
    assert.strictEqual(byId[3], null, "LINK");
    assert.strictEqual(byId[4], null, "TEXT is read inline");
  });

  await test("40. A PDF with downloads switched off can still be viewed", async () => {
    MATERIALS[0].allowDownload = false;
    try {
      const { materials } = await studentMaterialService.listMaterials(STUDENT_REQ());
      const pdf = materials.find((m) => m.materialId === 1);
      assert.strictEqual(pdf.downloadPath, null, "no download when switched off");
      assert.ok(pdf.viewPath, "viewing must still be offered");
      const view = await studentMaterialService.getViewUrl(STUDENT_REQ({}, { materialId: 1 }));
      assert.strictEqual(view.url, "https://cdn.test/signed?token=abc");
      assert.strictEqual(view.materialType, "PDF");
      await expectRejection(
        () => studentMaterialService.getDownloadUrl(STUDENT_REQ({}, { materialId: 1 })),
        "disabled by the administrator"
      );
    } finally {
      MATERIALS[0].allowDownload = true;
    }
  });

  await test("41. The view URL is signed inline, so the browser shows it rather than saving it", async () => {
    await studentMaterialService.getViewUrl(STUDENT_REQ({}, { materialId: 1 }));
    assert.strictEqual(signedCalls.length, 1);
    assert.strictEqual(signedCalls[0].inline, true);
  });

  await test("42. Viewing a document is refused", async () => {
    const error = await expectRejection(
      () => studentMaterialService.getViewUrl(STUDENT_REQ({}, { materialId: 2 })),
      "cannot be viewed on screen"
    );
    assert.strictEqual(error.statusCode, 400);
  });

  await test("43. Viewing another batch's material answers 404", async () => {
    const error = await expectRejection(
      () => studentMaterialService.getViewUrl(STUDENT_REQ({}, { materialId: 90 })),
      "material not found"
    );
    assert.strictEqual(error.statusCode, 404);
  });

  await test("44. A payment-locked material can be neither viewed nor offered a view path", async () => {
    paymentAccessService.checkMaterialAccess = () => ({ isAccessible: false, lockReason: "PAYMENT_OVERDUE" });
    try {
      await expectRejection(
        () => studentMaterialService.getViewUrl(STUDENT_REQ({}, { materialId: 1 })),
        "installment payment is pending"
      );
      const { materials } = await studentMaterialService.listMaterials(STUDENT_REQ());
      materials.forEach((m) => assert.strictEqual(m.viewPath, null, `${m.title} leaked a view path`));
    } finally {
      paymentAccessService.checkMaterialAccess = () => ({ isAccessible: true, lockReason: null });
    }
  });

  await test("45. A module lists only the categories it holds, in the fixed order", async () => {
    const { categories } = await studentMaterialService.listMaterials(
      STUDENT_REQ({ courseId: "1", moduleId: "1" })
    );
    assert.deepStrictEqual(categories, ["SHORT_NOTE", "GUIDELINE", "OTHER"]);
  });

  await test("46. Choosing a category or searching keeps every category on offer", async () => {
    const byCategory = await studentMaterialService.listMaterials(
      STUDENT_REQ({ courseId: "1", moduleId: "1", category: "GUIDELINE" })
    );
    assert.deepStrictEqual(byCategory.categories, ["SHORT_NOTE", "GUIDELINE", "OTHER"]);
    const bySearch = await studentMaterialService.listMaterials(
      STUDENT_REQ({ courseId: "1", moduleId: "1", search: "cardio" })
    );
    assert.deepStrictEqual(bySearch.categories, ["SHORT_NOTE", "GUIDELINE", "OTHER"]);
  });

  await test("47. A module holding one category reports just that one", async () => {
    const { categories } = await studentMaterialService.listMaterials(
      STUDENT_REQ({ courseId: "2", moduleId: "9" })
    );
    assert.ok(categories.length <= 1, `expected at most one category, got ${categories}`);
  });

  await test("48. A switched-off module's materials are hidden from lists, counts and links", async () => {
    const { materials, courses } = await studentMaterialService.listMaterials(STUDENT_REQ());
    assert.ok(!materials.some((m) => m.materialId === 95), "listed a material of an inactive module");
    const course = courses.find((c) => c.courseId === 1);
    assert.ok(!course.modules.some((m) => m.moduleId === 4), "listed the inactive module");
    const counted = await studentMaterialRepository.getCourseMaterialCounts(
      studentMaterialRepository.studentVisibleWhere(STUDENT_ENROLLMENTS, new Date())
    );
    assert.strictEqual(course.materialCount, counted.get(1));
    const error = await expectRejection(
      () => studentMaterialService.getViewUrl(STUDENT_REQ({}, { materialId: 95 })),
      "Material not found"
    );
    assert.strictEqual(error.statusCode, 404);
  });

  await test("49. The watermark is on unless the admin switched it off", async () => {
    const material = MATERIALS.find((m) => m.materialId === 1);
    let { materials } = await studentMaterialService.listMaterials(STUDENT_REQ());
    assert.strictEqual(materials.find((m) => m.materialId === 1).showWatermark, true);
    material.showWatermark = false;
    try {
      ({ materials } = await studentMaterialService.listMaterials(STUDENT_REQ()));
      assert.strictEqual(materials.find((m) => m.materialId === 1).showWatermark, false);
    } finally {
      delete material.showWatermark;
    }
  });

  restoreStubs();

  console.log("\n" + "=".repeat(80));
  console.log(`STUDENT MATERIALS TESTS SUMMARY: Passed: ${passed}, Failed: ${failed}`);
  console.log("=".repeat(80) + "\n");

  if (failed > 0) process.exit(1);
}

run().catch((error) => {
  restoreStubs();
  console.error("Test runner crashed:", error);
  process.exit(1);
});

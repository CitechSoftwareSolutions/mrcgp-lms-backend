/**
 * STRICT IN-MEMORY UNIT TEST SUITE
 * Student teams (Online/Physical x Individual/Group), material audiences,
 * course-wide material uploads and shared-file safety.
 *
 * This suite runs 100% IN-MEMORY.
 * ZERO connection to DATABASE_URL / PostgreSQL / Neon.
 * ZERO operations to Cloudflare R2.
 */

const assert = require("assert");

// 1. Prevent src/config/db.js from instantiating pg.Pool or connecting anywhere
const dbModulePath = require.resolve("../src/config/db");
require.cache[dbModulePath] = {
  id: dbModulePath,
  filename: dbModulePath,
  loaded: true,
  exports: {},
};

// 2. Import modules under test
const { normalizeAudienceTeams, normalizeTeam, STUDENT_TEAMS } = require("../src/config/studentTeams");
const studentMaterialRepository = require("../src/repositories/studentMaterial.repository");
const materialRepository = require("../src/repositories/material.repository");
const storageService = require("../src/services/storage.service");
const materialService = require("../src/services/material.service");
const materialController = require("../src/controllers/material.controller");
const courseRepository = require("../src/repositories/course.repository");
const courseService = require("../src/services/course.service");
const studentService = require("../src/services/student.service");
const { validateUpdateEnrollment, validateBatchAssignment } = require("../src/validators/student.validator");

const originals = {
  material: { ...materialRepository },
  storage: { ...storageService },
  course: { ...courseRepository },
};

function restoreStubs() {
  Object.assign(materialRepository, originals.material);
  Object.assign(storageService, originals.storage);
  Object.assign(courseRepository, originals.course);
}

let passed = 0;
let failed = 0;

async function test(name, fn) {
  restoreStubs();
  try {
    await fn();
    passed++;
    console.log(`  ✅ ${name}`);
  } catch (error) {
    failed++;
    console.log(`  ❌ ${name}\n     ${error.message}`);
  }
}

// Module rules read the module and its sub-modules first; a plain main module by default
function stubMainModule() {
  courseRepository.getModuleInCourse = async (id) => ({ moduleId: Number(id), courseId: 1, parentModuleId: null, contentType: "BOTH" });
  courseRepository.getSubModules = async () => [];
  courseRepository.setSubModulesContentType = async () => ({ count: 0 });
}

async function expectStatus(promiseOrFn, statusCode, messagePart) {
  let caught = null;
  try {
    await (typeof promiseOrFn === "function" ? promiseOrFn() : promiseOrFn);
  } catch (err) {
    caught = err;
  }
  assert.ok(caught, `expected an error with status ${statusCode}`);
  assert.strictEqual(caught.statusCode, statusCode, `status: ${caught.message}`);
  if (messagePart) assert.ok(caught.message.includes(messagePart), `message: ${caught.message}`);
}

/**
 * Evaluate the team part of studentVisibleWhere against one material, the way
 * Postgres would: every AND clause must hold. The batch scopes are an OR; the
 * active-module rule has no team part and is assumed to hold here.
 */
function passesTeamRule(where, material) {
  const audience = material.audienceTeams || [];
  return where.AND.every((clause) =>
    !clause.OR ||
    clause.OR.some((scope) => {
      if (scope.batchId !== material.batchId) return false;
      if (scope.module && scope.module.courseId !== material.courseId) return false;
      if (scope.audienceTeams?.isEmpty) return audience.length === 0;
      return scope.OR.some((alt) =>
        alt.audienceTeams.isEmpty ? audience.length === 0 : audience.includes(alt.audienceTeams.has)
      );
    })
  );
}

/** A mock Express response for validator middleware */
function mockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

function runValidator(validator, body) {
  const req = { body };
  const res = mockRes();
  let nextCalled = false;
  validator(req, res, () => {
    nextCalled = true;
  });
  return { req, res, nextCalled };
}

// Fixture for material creation: course 1 has batches 10 and 11, course 2 has batch 20
const BATCHES = {
  10: { batchId: 10, courseId: 1 },
  11: { batchId: 11, courseId: 1 },
  20: { batchId: 20, courseId: 2 },
};

function stubCreateRepo() {
  const calls = { single: null, many: null };
  materialRepository.getModuleById = async (id) => (id === 5 ? { moduleId: 5, courseId: 1 } : null);
  materialRepository.getBatchById = async (id) => BATCHES[id] || null;
  materialRepository.getCourseById = async () => ({ courseId: 1, durationWeeks: 12 });
  materialRepository.createMaterial = async (data) => {
    calls.single = data;
    return { materialId: 1, ...data };
  };
  materialRepository.createMaterialsForBatches = async (data, batchIds) => {
    calls.many = { data, batchIds };
    return batchIds.map((batchId, i) => ({ materialId: 100 + i, ...data, batchId }));
  };
  return calls;
}

const LINK_MATERIAL = {
  moduleId: 5,
  category: "GUIDELINE",
  materialType: "LINK",
  title: "NICE guideline",
  fileUrl: "https://nice.org.uk/guidance",
};

async function run() {
  console.log("\nStudent teams & material audiences\n");

  // -------------------------------------------------------------------------
  // Team values
  // -------------------------------------------------------------------------
  await test("1. Audiences accept arrays, JSON and comma lists, deduplicated in a fixed order", async () => {
    assert.deepStrictEqual(normalizeAudienceTeams(["physical_group", "ONLINE_GROUP", "ONLINE_GROUP"]), [
      "ONLINE_GROUP",
      "PHYSICAL_GROUP",
    ]);
    assert.deepStrictEqual(normalizeAudienceTeams('["ONLINE_INDIVIDUAL"]'), ["ONLINE_INDIVIDUAL"]);
    assert.deepStrictEqual(normalizeAudienceTeams("ONLINE_GROUP, PHYSICAL_GROUP"), ["ONLINE_GROUP", "PHYSICAL_GROUP"]);
  });

  await test("2. An empty audience, or every team, is stored as [] meaning everyone", async () => {
    assert.deepStrictEqual(normalizeAudienceTeams(undefined), []);
    assert.deepStrictEqual(normalizeAudienceTeams(""), []);
    assert.deepStrictEqual(normalizeAudienceTeams("[]"), []);
    assert.deepStrictEqual(normalizeAudienceTeams([...STUDENT_TEAMS]), []);
  });

  await test("3. Unknown teams are rejected", async () => {
    await expectStatus(() => normalizeAudienceTeams(["HYBRID_GROUP"]), 400, "Invalid team");
    await expectStatus(() => normalizeTeam("everyone"), 400, "Invalid team");
    await expectStatus(() => normalizeAudienceTeams("{bad json"), 400);
  });

  // -------------------------------------------------------------------------
  // What a student sees
  // -------------------------------------------------------------------------
  const MATERIALS = [
    { id: "everyone-10", batchId: 10, audienceTeams: [] },
    { id: "online-group-10", batchId: 10, audienceTeams: ["ONLINE_GROUP"] },
    { id: "all-online-10", batchId: 10, audienceTeams: ["ONLINE_INDIVIDUAL", "ONLINE_GROUP"] },
    { id: "physical-10", batchId: 10, audienceTeams: ["PHYSICAL_INDIVIDUAL", "PHYSICAL_GROUP"] },
    { id: "online-individual-10", batchId: 10, audienceTeams: ["ONLINE_INDIVIDUAL"] },
    { id: "physical-group-11", batchId: 11, audienceTeams: ["PHYSICAL_GROUP"] },
    { id: "online-group-11", batchId: 11, audienceTeams: ["ONLINE_GROUP"] },
    { id: "everyone-20", batchId: 20, audienceTeams: [] },
  ];

  await test("4. A student sees everyone-materials and those aimed at their team, per batch", async () => {
    // Online-group in batch 10, physical-group in batch 11, not enrolled in 20
    const where = studentMaterialRepository.studentVisibleWhere(
      [
        { batchId: 10, team: "ONLINE_GROUP" },
        { batchId: 11, team: "PHYSICAL_GROUP" },
      ],
      new Date()
    );
    const seen = MATERIALS.filter((m) => passesTeamRule(where, m)).map((m) => m.id);
    assert.deepStrictEqual(seen, ["everyone-10", "online-group-10", "all-online-10", "physical-group-11"]);
  });

  await test("5. A team in one batch never unlocks team-materials in another batch", async () => {
    const where = studentMaterialRepository.studentVisibleWhere([{ batchId: 11, team: "ONLINE_GROUP" }], new Date());
    const seen = MATERIALS.filter((m) => passesTeamRule(where, m)).map((m) => m.id);
    assert.deepStrictEqual(seen, ["online-group-11"]);
  });

  await test("6. Without a known team, only everyone-materials are visible (fails closed)", async () => {
    const where = studentMaterialRepository.studentVisibleWhere([10], new Date());
    const seen = MATERIALS.filter((m) => passesTeamRule(where, m)).map((m) => m.id);
    assert.deepStrictEqual(seen, ["everyone-10"]);
  });

  await test("7. Filters that replace batchId or OR cannot remove the team rule", async () => {
    const where = studentMaterialRepository.studentVisibleWhere([{ batchId: 10, team: "ONLINE_GROUP" }], new Date());
    where.batchId = 10; // what the batch filter in listMaterials does
    assert.ok(
      Array.isArray(where.AND) && where.AND.some((clause) => Array.isArray(clause.OR)),
      "team rule lives under AND"
    );
    assert.ok(Array.isArray(where.OR), "deadline rule still present");
  });

  // -------------------------------------------------------------------------
  // Uploading
  // -------------------------------------------------------------------------
  await test("8. A single-batch upload works as before and stores its audience", async () => {
    const calls = stubCreateRepo();
    const created = await materialService.createMaterial(
      { ...LINK_MATERIAL, batchId: 10, audienceTeams: '["PHYSICAL_GROUP","PHYSICAL_INDIVIDUAL"]' },
      null,
      1
    );
    assert.strictEqual(calls.single.batchId, 10);
    assert.deepStrictEqual(calls.single.audienceTeams, ["PHYSICAL_INDIVIDUAL", "PHYSICAL_GROUP"]);
    assert.strictEqual(calls.many, null);
    assert.ok(!("batchCopies" in created));
  });

  await test("9. An upload without an audience is visible to everyone", async () => {
    const calls = stubCreateRepo();
    await materialService.createMaterial({ ...LINK_MATERIAL, batchId: 10 }, null, 1);
    assert.deepStrictEqual(calls.single.audienceTeams, []);
  });

  await test("10. A course-wide upload creates one copy per selected batch, atomically", async () => {
    const calls = stubCreateRepo();
    const created = await materialService.createMaterial(
      { ...LINK_MATERIAL, batchIds: "[10,11,10]", audienceTeams: ["ONLINE_GROUP"], weekNumber: 3 },
      null,
      1
    );
    assert.deepStrictEqual(calls.many.batchIds, [10, 11], "duplicates removed");
    assert.ok(!("batchId" in calls.many.data), "batch comes from each copy");
    assert.deepStrictEqual(calls.many.data.audienceTeams, ["ONLINE_GROUP"]);
    assert.strictEqual(calls.many.data.weekNumber, 3);
    assert.strictEqual(created.batchCopies.length, 2);
    assert.strictEqual(created.materialId, 100, "first copy returned as the material");
  });

  await test("11. Every batch of a course-wide upload must belong to the module's course", async () => {
    stubCreateRepo();
    await expectStatus(
      materialService.createMaterial({ ...LINK_MATERIAL, batchIds: [10, 20] }, null, 1),
      400,
      "module's course"
    );
  });

  await test("12. A missing batch is rejected while an empty batch list or omitted batch creates a course-wide material", async () => {
    const calls = stubCreateRepo();
    await expectStatus(materialService.createMaterial({ ...LINK_MATERIAL, batchIds: [10, 99] }, null, 1), 404);

    // Empty batchIds -> course-level (batchId: null)
    const createdEmpty = await materialService.createMaterial({ ...LINK_MATERIAL, batchIds: "[]" }, null, 1);
    assert.strictEqual(calls.single.batchId, null);
    assert.strictEqual(createdEmpty.batchId, null);

    // Neither batchId nor batchIds -> course-level (batchId: null)
    calls.single = null;
    const createdNoBatch = await materialService.createMaterial({ ...LINK_MATERIAL, weekNumber: 2 }, null, 1);
    assert.strictEqual(calls.single.batchId, null);
    assert.strictEqual(calls.single.weekNumber, 2);
    assert.strictEqual(createdNoBatch.batchId, null);
  });

  await test("12b. A new student in any batch of a course sees previously uploaded course-wide materials (with team rules)", async () => {
    const courseMaterials = [
      { id: "course1-everyone", batchId: null, courseId: 1, audienceTeams: [] },
      { id: "course1-online-group", batchId: null, courseId: 1, audienceTeams: ["ONLINE_GROUP"] },
      { id: "course1-physical-only", batchId: null, courseId: 1, audienceTeams: ["PHYSICAL_GROUP"] },
      { id: "course2-everyone", batchId: null, courseId: 2, audienceTeams: [] },
      { id: "batch-old", batchId: 10, courseId: 1, audienceTeams: [] },
      { id: "batch-new", batchId: 99, courseId: 1, audienceTeams: [] },
    ];
    // Brand-new student enrolled in a newly created batch 99 of course 1
    const where = studentMaterialRepository.studentVisibleWhere(
      [{ batchId: 99, courseId: 1, team: "ONLINE_GROUP" }],
      new Date()
    );
    const seen = courseMaterials.filter((m) => passesTeamRule(where, m)).map((m) => m.id);
    assert.deepStrictEqual(seen, ["course1-everyone", "course1-online-group", "batch-new"]);
  });

  await test("13. A file is uploaded once for a course-wide upload, and removed if saving fails", async () => {
    const uploads = [];
    const deleted = [];
    stubCreateRepo();
    materialRepository.createMaterialsForBatches = async () => {
      throw new Error("db down");
    };
    storageService.uploadFile = async (args) => {
      uploads.push(args);
      return { key: "materials/a.pdf", fileUrl: "https://r2/materials/a.pdf" };
    };
    storageService.deleteFile = async (key) => deleted.push(key);

    const file = { buffer: Buffer.from("%PDF-1.7"), mimetype: "application/pdf", originalname: "a.pdf", size: 8 };
    let threw = false;
    try {
      await materialService.createMaterial(
        { ...LINK_MATERIAL, materialType: "PDF", category: "LECTURE_MATERIAL", fileUrl: undefined, batchIds: [10, 11] },
        file,
        1
      );
    } catch {
      threw = true;
    }
    assert.ok(threw);
    assert.strictEqual(uploads.length, 1, "one stored object shared by the copies");
    assert.deepStrictEqual(deleted, ["materials/a.pdf"]);
  });

  await test("14. Bulk upload returns every batch copy", async () => {
    stubCreateRepo();
    const list = await materialService.createMaterialsBulk(
      [
        { ...LINK_MATERIAL, batchIds: [10, 11] },
        { ...LINK_MATERIAL, batchId: 10 },
      ],
      [],
      1
    );
    assert.strictEqual(list.length, 3);
  });

  // -------------------------------------------------------------------------
  // Editing and deleting with shared files
  // -------------------------------------------------------------------------
  await test("15. The audience can be edited, and cleared back to everyone", async () => {
    let updated = null;
    materialRepository.getMaterialById = async () => ({ materialId: 7, materialType: "LINK", category: "GUIDELINE", batchId: 10, moduleId: 5 });
    materialRepository.updateMaterial = async (id, data) => {
      updated = data;
      return { materialId: id, ...data };
    };
    await materialService.updateMaterial(7, { audienceTeams: ["ONLINE_INDIVIDUAL"] });
    assert.deepStrictEqual(updated.audienceTeams, ["ONLINE_INDIVIDUAL"]);
    await materialService.updateMaterial(7, { audienceTeams: "[]" });
    assert.deepStrictEqual(updated.audienceTeams, []);
  });

  await test("15b. A course-wide material (batchId: null) can be updated without requiring a batch", async () => {
    let updated = null;
    materialRepository.getModuleById = async (id) => (id === 5 ? { moduleId: 5, courseId: 1 } : null);
    materialRepository.getCourseById = async () => ({ courseId: 1, durationWeeks: 12 });
    materialRepository.getMaterialById = async () => ({ materialId: 8, materialType: "LINK", category: "GUIDELINE", batchId: null, moduleId: 5 });
    materialRepository.updateMaterial = async (id, data) => {
      updated = data;
      return { materialId: id, ...data };
    };
    await materialService.updateMaterial(8, { weekNumber: 4, visibility: "HIDDEN" });
    assert.strictEqual(updated.weekNumber, 4);
    assert.strictEqual(updated.visibility, "HIDDEN");
  });

  function stubDelete(othersUsingFile) {
    const deleted = [];
    materialRepository.getMaterialWithDependencyCounts = async () => ({
      materialId: 7,
      materialType: "PDF",
      fileUrl: "https://r2/materials/a.pdf",
      _count: { materialProgress: 0 },
    });
    materialRepository.deleteMaterial = async (id) => ({ materialId: id });
    materialRepository.countOtherMaterialsUsingFile = async () => othersUsingFile;
    storageService.extractKeyFromUrl = () => "materials/a.pdf";
    storageService.deleteFile = async (key) => deleted.push(key);
    return deleted;
  }

  await test("16. Deleting one batch's copy keeps the file the other copies still use", async () => {
    const deleted = stubDelete(1);
    await materialService.deleteMaterial(7);
    assert.deepStrictEqual(deleted, []);
  });

  await test("17. Deleting the last copy removes the file", async () => {
    const deleted = stubDelete(0);
    await materialService.deleteMaterial(7);
    assert.deepStrictEqual(deleted, ["materials/a.pdf"]);
  });

  await test("18. Replacing a shared file on one copy leaves the old file for the others", async () => {
    const deleted = [];
    materialRepository.getMaterialById = async () => ({
      materialId: 7,
      materialType: "PDF",
      category: "LECTURE_MATERIAL",
      fileUrl: "https://r2/materials/a.pdf",
      batchId: 10,
      moduleId: 5,
    });
    materialRepository.updateMaterial = async (id, data) => ({ materialId: id, ...data });
    materialRepository.countOtherMaterialsUsingFile = async () => 1;
    storageService.uploadFile = async () => ({ key: "materials/b.pdf", fileUrl: "https://r2/materials/b.pdf" });
    storageService.extractKeyFromUrl = () => "materials/a.pdf";
    storageService.deleteFile = async (key) => deleted.push(key);

    const file = { buffer: Buffer.from("%PDF-1.7"), mimetype: "application/pdf", originalname: "b.pdf", size: 8 };
    await materialService.updateMaterial(7, {}, file);
    assert.deepStrictEqual(deleted, []);
  });

  // -------------------------------------------------------------------------
  // Assigning students to teams
  // -------------------------------------------------------------------------
  await test("19. Assigning a student accepts a team, normalized, and rejects unknown ones", async () => {
    const ok = runValidator(validateBatchAssignment, { batchId: 10, team: "physical_individual" });
    assert.ok(ok.nextCalled);
    assert.strictEqual(ok.req.body.team, "PHYSICAL_INDIVIDUAL");

    const bad = runValidator(validateBatchAssignment, { batchId: 10, team: "VIP" });
    assert.ok(!bad.nextCalled);
    assert.strictEqual(bad.res.statusCode, 400);
    assert.ok(bad.res.body.errors.team);
  });

  await test("20. A student's team can be changed on its own", async () => {
    const ok = runValidator(validateUpdateEnrollment, { team: "ONLINE_INDIVIDUAL" });
    assert.ok(ok.nextCalled, "team alone is a valid update");
    const empty = runValidator(validateUpdateEnrollment, {});
    assert.strictEqual(empty.res.statusCode, 400);
  });

  await test("21. Registering a student with an unknown team is rejected before anything is saved", async () => {
    await expectStatus(
      studentService.registerStudent({ fullName: "Test Student", email: "t@example.com", team: "VIP" }),
      400,
      "Invalid team"
    );
  });

  restoreStubs();

  // -------------------------------------------------------------------------
  // Copies of one upload, deleting, opening, modules
  // -------------------------------------------------------------------------
  await test("22. A multi-batch upload gives its copies one shared group", async () => {
    const created = [];
    const prismaStub = {
      lectureMaterial: { create: ({ data }) => (created.push(data), data) },
      $transaction: async (ops) => ops,
    };
    const dbPath = require.resolve("../src/config/db");
    const saved = require.cache[dbPath].exports;
    Object.assign(require.cache[dbPath].exports, prismaStub);
    try {
      await originals.material.createMaterialsForBatches({ title: "Notes" }, [10, 11]);
    } finally {
      Object.keys(prismaStub).forEach((key) => delete saved[key]);
    }
    assert.strictEqual(created.length, 2);
    assert.ok(created[0].copyGroupId, "copies carry a group");
    assert.strictEqual(created[0].copyGroupId, created[1].copyGroupId);
  });

  await test("23. Editing one copy changes every copy, batch excepted", async () => {
    let others = null;
    materialRepository.getMaterialById = async () => ({ materialId: 7, materialType: "LINK", category: "GUIDELINE", batchId: 10, moduleId: 5, copyGroupId: "g1" });
    materialRepository.updateMaterial = async (id, data) => ({ materialId: id, ...data });
    materialRepository.updateOtherCopies = async (group, excludeId, data) => {
      others = { group, excludeId, data };
      return 1;
    };
    await materialService.updateMaterial(7, { title: "Renamed", allowDownload: "false" });
    assert.deepStrictEqual(others.group, "g1");
    assert.strictEqual(others.excludeId, 7);
    assert.strictEqual(others.data.title, "Renamed");
    assert.strictEqual(others.data.allowDownload, false);
  });

  await test("23b. Switching the watermark off is saved, on every copy", async () => {
    let saved = null;
    let others = null;
    materialRepository.getMaterialById = async () => ({ materialId: 7, materialType: "PDF", category: "GUIDELINE", batchId: 10, moduleId: 5, copyGroupId: "g1" });
    materialRepository.updateMaterial = async (id, data) => ((saved = data), { materialId: id, ...data });
    materialRepository.updateOtherCopies = async (group, excludeId, data) => ((others = data), 1);
    await materialService.updateMaterial(7, { showWatermark: "false" });
    assert.strictEqual(saved.showWatermark, false);
    assert.strictEqual(others.showWatermark, false);
  });

  await test("24. A single material does not touch other rows", async () => {
    let touched = false;
    materialRepository.getMaterialById = async () => ({ materialId: 7, materialType: "LINK", category: "GUIDELINE", batchId: 10, moduleId: 5, copyGroupId: null });
    materialRepository.updateMaterial = async (id, data) => ({ materialId: id, ...data });
    materialRepository.updateOtherCopies = async () => ((touched = true), 0);
    await materialService.updateMaterial(7, { title: "Renamed" });
    assert.strictEqual(touched, false);
  });

  await test("25. A material students have opened can be deleted, with every copy", async () => {
    let deletedOthers = null;
    let deletedFiles = [];
    materialRepository.getMaterialWithDependencyCounts = async () => ({
      materialId: 7, materialType: "PDF", fileUrl: "https://acc.r2.cloudflarestorage.com/materials/a.pdf",
      copyGroupId: "g1", _count: { materialProgress: 4 },
    });
    materialRepository.deleteOtherCopies = async (group, excludeId) => ((deletedOthers = { group, excludeId }), 2);
    materialRepository.deleteMaterial = async (id) => ({ materialId: id });
    materialRepository.countOtherMaterialsUsingFile = async () => 0;
    storageService.extractKeyFromUrl = () => "materials/a.pdf";
    storageService.deleteFile = async (key) => deletedFiles.push(key);
    const result = await materialService.deleteMaterial(7);
    assert.strictEqual(result.materialId, 7);
    assert.deepStrictEqual(deletedOthers, { group: "g1", excludeId: 7 });
    assert.deepStrictEqual(deletedFiles, ["materials/a.pdf"], "the shared file goes once nothing uses it");
  });

  await test("26. The admin download can answer with the link instead of redirecting", async () => {
    materialRepository.getMaterialById = async () => ({ materialId: 7, materialType: "PDF", fileUrl: "https://acc.r2.cloudflarestorage.com/materials/a.pdf", fileName: "a.pdf" });
    storageService.extractKeyFromUrl = () => "materials/a.pdf";
    let signedInline = null;
    storageService.getSignedDownloadUrl = async ({ inline }) => ((signedInline = inline), "https://signed.test/a.pdf");
    const res = {
      statusCode: 200, body: null, redirected: null,
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; },
      redirect(code, url) { this.redirected = url; return this; },
    };
    await materialController.downloadMaterial(
      { params: { materialId: "7" }, query: { format: "json", inline: "1" }, user: { role: "ADMIN" } },
      res
    );
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.data.url, "https://signed.test/a.pdf");
    assert.strictEqual(signedInline, true);
    assert.strictEqual(res.redirected, null);
  });

  await test("27. A module that still has materials or recordings cannot be deleted", async () => {
    stubMainModule();
    let deleted = false;
    courseRepository.countModuleContent = async () => ({ materials: 2, recordings: 1 });
    courseRepository.deleteModule = async () => ((deleted = true), { moduleId: 5 });
    await expectStatus(() => courseService.deleteModule(1, 5), 409, "2 materials and 1 recording");
    assert.strictEqual(deleted, false);
  });

  await test("28. An empty module can be deleted", async () => {
    stubMainModule();
    courseRepository.countModuleContent = async () => ({ materials: 0, recordings: 0 });
    courseRepository.deleteModule = async () => ({ moduleId: 5 });
    const result = await courseService.deleteModule(1, 5);
    assert.strictEqual(result.moduleId, 5);
  });

  await test("28b. A Recordings-only module takes no materials", async () => {
    stubCreateRepo();
    const original = materialRepository.getModuleById;
    materialRepository.getModuleById = async (id) =>
      id === 5 ? { moduleId: 5, courseId: 1, contentType: "RECORDINGS" } : null;
    try {
      await assert.rejects(
        () => materialService.createMaterial({ ...LINK_MATERIAL, batchId: 10 }, null, 1),
        /recordings only/
      );
    } finally {
      materialRepository.getModuleById = original;
    }
  });

  await test("28c. A module cannot switch away from content it still holds", async () => {
    stubMainModule();
    courseRepository.countModuleContent = async () => ({ materials: 3, recordings: 0 });
    courseRepository.updateModule = async () => ({ moduleId: 5 });
    await assert.rejects(() => courseService.updateModule(1, 5, { contentType: "recordings" }), /still has 3 materials/);
    // Materials, or Both, keep what it holds
    assert.strictEqual((await courseService.updateModule(1, 5, { contentType: "MATERIALS" })).moduleId, 5);
    assert.strictEqual((await courseService.updateModule(1, 5, { contentType: "BOTH" })).moduleId, 5);
    await assert.rejects(() => courseService.updateModule(1, 5, { contentType: "VIDEOS" }), /Invalid module type/);
  });

  await test("28d. A sub-module goes under a main module of the same course, one level only", async () => {
    stubMainModule();
    courseRepository.getCourseById = async () => ({ courseId: 1 });
    courseRepository.getNextModuleOrder = async () => 7;
    let created = null;
    courseRepository.createModule = async (courseId, data) => (created = { courseId, ...data });
    courseRepository.getModuleInCourse = async (id) =>
      Number(id) === 5
        ? { moduleId: 5, courseId: 1, parentModuleId: null, contentType: "RECORDINGS" }
        : Number(id) === 6
          ? { moduleId: 6, courseId: 1, parentModuleId: 5, contentType: "RECORDINGS" }
          : null;
    // Takes the main module's type, whatever was asked
    await courseService.createModule(1, { moduleName: "Cardiology", parentModuleId: "5", contentType: "MATERIALS" });
    assert.strictEqual(created.parentModuleId, 5);
    assert.strictEqual(created.contentType, "RECORDINGS");
    // No sub-module under a sub-module, and none under another course's module
    await expectStatus(() => courseService.createModule(1, { moduleName: "X", parentModuleId: 6 }), 400, "cannot have its own sub-modules");
    await expectStatus(() => courseService.createModule(1, { moduleName: "X", parentModuleId: 99 }), 400, "not found in this course");
    // A plain module stays a main module
    await courseService.createModule(1, { moduleName: "Renal" });
    assert.strictEqual(created.parentModuleId, null);
  });

  await test("28e. Sub-modules follow the main module: type, and delete order", async () => {
    stubMainModule();
    courseRepository.countModuleContent = async (id) =>
      Number(id) === 6 ? { materials: 2, recordings: 0 } : { materials: 0, recordings: 0 };
    courseRepository.getModuleInCourse = async (id) =>
      Number(id) === 6
        ? { moduleId: 6, courseId: 1, parentModuleId: 5, contentType: "BOTH" }
        : { moduleId: Number(id), courseId: 1, parentModuleId: null, contentType: "BOTH" };
    courseRepository.getSubModules = async (id) => (Number(id) === 5 ? [{ moduleId: 6, moduleName: "Cardiology" }] : []);
    let carried = null;
    courseRepository.setSubModulesContentType = async (id, type) => ((carried = [id, type]), { count: 1 });
    courseRepository.updateModule = async (id) => ({ moduleId: Number(id) });
    // A sub-module's type is its main module's
    await expectStatus(() => courseService.updateModule(1, 6, { contentType: "RECORDINGS" }), 400, "main module");
    // The main module cannot drop a kind its sub-modules still hold
    await expectStatus(() => courseService.updateModule(1, 5, { contentType: "RECORDINGS" }), 409, "sub-modules still have 2 materials");
    // ...and a type it can take is carried down to them
    await courseService.updateModule(1, 5, { contentType: "MATERIALS" });
    assert.deepStrictEqual(carried, [5, "MATERIALS"]);
    // A main module with sub-modules cannot be deleted
    let deleted = false;
    courseRepository.deleteModule = async () => ((deleted = true), { moduleId: 5 });
    await expectStatus(() => courseService.deleteModule(1, 5), 409, "1 sub-module");
    assert.strictEqual(deleted, false);
  });

  await test("29. The overview lists courses, modules in order, and each module's summary", async () => {
    materialRepository.getCoursesWithModules = async () => [
      {
        courseId: 1, courseName: "MRCGP", coverImageKey: null, status: "ACTIVE",
        modules: [
          { moduleId: 5, moduleName: "Cardiology", moduleOrder: 1, status: "ACTIVE" },
          { moduleId: 6, moduleName: "Renal", moduleOrder: 2, status: "INACTIVE" },
        ],
      },
    ];
    materialRepository.getModuleMaterialBreakdown = async () => [
      { moduleId: 5, category: "SHORT_NOTE", visibility: "VISIBLE", status: "ACTIVE", allowDownload: true, _count: { _all: 2 } },
      { moduleId: 5, category: "GUIDELINE", visibility: "HIDDEN", status: "INACTIVE", allowDownload: false, _count: { _all: 1 } },
    ];
    const [course] = await materialService.getMaterialOverview();
    assert.strictEqual(course.materialCount, 3);
    assert.deepStrictEqual(course.modules.map((m) => m.moduleId), [5, 6]);
    const cardio = course.modules[0].summary;
    assert.strictEqual(cardio.total, 3);
    assert.strictEqual(cardio.hidden, 1);
    assert.strictEqual(cardio.noDownload, 1);
    assert.strictEqual(cardio.byCategory.SHORT_NOTE, 2);
    assert.strictEqual(cardio.byCategory.GUIDELINE, 1);
    assert.strictEqual(course.modules[1].summary.total, 0, "an empty module is listed with zero");
    assert.strictEqual(course.modules[1].status, "INACTIVE");
  });

  console.log("\n" + "=".repeat(80));
  console.log(`MATERIAL TEAMS TESTS SUMMARY: Passed: ${passed}, Failed: ${failed}`);
  console.log("=".repeat(80) + "\n");

  if (failed > 0) process.exit(1);
}

run().catch((error) => {
  restoreStubs();
  console.error("Test runner crashed:", error);
  process.exit(1);
});

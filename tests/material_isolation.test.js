/**
 * STRICT IN-MEMORY UNIT & ISOLATION TEST SUITE
 *
 * This test suite verifies Material Management isolation WITHOUT connecting
 * to any database or calling Cloudflare R2.
 *
 * All repository and storage operations are completely stubbed in memory.
 */

const assert = require("assert");

// 1. Prevent src/config/db.js from instantiating pg.Pool or connecting to DATABASE_URL
const dbModulePath = require.resolve("../src/config/db");
require.cache[dbModulePath] = {
  id: dbModulePath,
  filename: dbModulePath,
  loaded: true,
  exports: {}, // Dummy object: zero DB connections created
};

// 2. Import modules under test
const materialRepository = require("../src/repositories/material.repository");
const storageService = require("../src/services/storage.service");
const materialService = require("../src/services/material.service");

// Save original methods for full restoration after test run
const originalRepoMethods = { ...materialRepository };
const originalStorageMethods = { ...storageService };

// In-Memory Database Store
let inMemoryMaterials = [];
let nextMaterialId = 200;

const mockModule = {
  moduleId: 10,
  courseId: 1,
  moduleName: "Module 1: Cardiology",
  status: "ACTIVE",
};

const mockBatch = {
  batchId: 20,
  courseId: 1,
  batchName: "Batch 2026-A",
  status: "ACTIVE",
};

// Tracking calls to verify storage behavior
const storageSpy = {
  uploads: [],
  deletes: [],
  reset() {
    this.uploads = [];
    this.deletes = [];
  },
};

/**
 * Setup in-memory stubs for materialRepository and storageService
 */
function setupStubs() {
  // Stub materialRepository methods
  materialRepository.getModuleById = async (id) => {
    return id === mockModule.moduleId ? { ...mockModule } : null;
  };

  materialRepository.getBatchById = async (id) => {
    return id === mockBatch.batchId ? { ...mockBatch } : null;
  };

  materialRepository.createMaterial = async (data) => {
    const record = {
      materialId: nextMaterialId++,
      ...data,
      uploadedAt: new Date(),
      module: { ...mockModule },
      batch: { ...mockBatch },
      uploader: { userId: data.uploadedBy, fullName: "Test Admin", email: "admin@test.com" },
    };
    inMemoryMaterials.push(record);
    return { ...record };
  };

  materialRepository.getMaterials = async ({ where = {}, orderBy = {} } = {}) => {
    return inMemoryMaterials.filter((mat) => {
      if (where.materialType) {
        if (typeof where.materialType === "string") {
          if (mat.materialType !== where.materialType) return false;
        } else if (Array.isArray(where.materialType.in)) {
          if (!where.materialType.in.includes(mat.materialType)) return false;
        }
      }
      if (where.moduleId && mat.moduleId !== where.moduleId) return false;
      if (where.batchId && mat.batchId !== where.batchId) return false;
      if (where.status && mat.status !== where.status) return false;
      return true;
    }).map((mat) => ({
      ...mat,
      module: { ...mockModule },
      batch: { ...mockBatch },
      uploader: { userId: mat.uploadedBy, fullName: "Test Admin", email: "admin@test.com" },
    }));
  };

  materialRepository.getMaterialById = async (id) => {
    const item = inMemoryMaterials.find((m) => m.materialId === Number(id));
    if (!item) return null;
    return {
      ...item,
      module: { ...mockModule },
      batch: { ...mockBatch },
      uploader: { userId: item.uploadedBy, fullName: "Test Admin", email: "admin@test.com" },
    };
  };

  materialRepository.updateMaterial = async (id, data) => {
    const idx = inMemoryMaterials.findIndex((m) => m.materialId === Number(id));
    if (idx === -1) throw new Error("Material not found in mock store");
    inMemoryMaterials[idx] = { ...inMemoryMaterials[idx], ...data };
    return {
      ...inMemoryMaterials[idx],
      module: { ...mockModule },
      batch: { ...mockBatch },
      uploader: { userId: inMemoryMaterials[idx].uploadedBy, fullName: "Test Admin", email: "admin@test.com" },
    };
  };

  materialRepository.getMaterialWithDependencyCounts = async (id) => {
    const item = inMemoryMaterials.find((m) => m.materialId === Number(id));
    if (!item) return null;
    return {
      ...item,
      _count: { materialProgress: 0 },
    };
  };

  materialRepository.deleteMaterial = async (id) => {
    const idx = inMemoryMaterials.findIndex((m) => m.materialId === Number(id));
    if (idx === -1) throw new Error("Material not found in mock store");
    const [deleted] = inMemoryMaterials.splice(idx, 1);
    return { ...deleted };
  };

  // Stub storageService methods
  storageService.uploadFile = async ({ buffer, originalname, mimetype, folder = "materials" }) => {
    storageSpy.uploads.push({ originalname, mimetype, folder, size: buffer?.length || 0 });
    const mockKey = `${folder}/mock-${Date.now()}-${originalname}`;
    return {
      key: mockKey,
      fileUrl: `https://mock-r2.medlms.com/${mockKey}`,
    };
  };

  storageService.deleteFile = async (key) => {
    storageSpy.deletes.push(key);
  };

  storageService.extractKeyFromUrl = (fileUrl) => {
    if (!fileUrl || typeof fileUrl !== "string") return null;
    const match = fileUrl.match(/(materials\/[^?#]+)/);
    return match ? match[1] : `materials/extracted-${Date.now()}`;
  };
}

/**
 * Restore original un-stubbed methods
 */
function restoreStubs() {
  Object.assign(materialRepository, originalRepoMethods);
  Object.assign(storageService, originalStorageMethods);
}

async function runMaterialIsolationUnitTests() {
  console.log("================================================================================");
  console.log("   MRCGP LMS — MATERIAL MANAGEMENT ISOLATION UNIT TEST SUITE");
  console.log("   (100% IN-MEMORY — ZERO DATABASE CALLS — ZERO CLOUDFLARE R2 CALLS)");
  console.log("================================================================================\n");

  setupStubs();

  let passed = 0;
  let failed = 0;

  async function test(name, fn) {
    try {
      await fn();
      console.log(`  ✅ ${name}`);
      passed++;
    } catch (err) {
      console.error(`  ❌ ${name}`);
      console.error(`     Reason: ${err.message}`);
      failed++;
    }
  }

  // Pre-seed in-memory store
  const seededVideoId = 100;
  const seededPdfId = 101;
  const seededLinkId = 102;

  inMemoryMaterials = [
    {
      materialId: seededVideoId,
      moduleId: mockModule.moduleId,
      batchId: mockBatch.batchId,
      materialType: "VIDEO",
      title: "Clinical Cardiology Lecture Recording",
      fileUrl: "https://r2.medlms.com/recordings/cardio1.mp4",
      durationSecs: 3600,
      uploadedBy: 1,
      status: "ACTIVE",
      visibility: "VISIBLE",
    },
    {
      materialId: seededPdfId,
      moduleId: mockModule.moduleId,
      batchId: mockBatch.batchId,
      materialType: "PDF",
      title: "NICE Clinical Guidelines Reference PDF",
      fileUrl: "https://mock-r2.medlms.com/materials/guidelines.pdf",
      pageCount: 15,
      uploadedBy: 1,
      status: "ACTIVE",
      visibility: "VISIBLE",
    },
    {
      materialId: seededLinkId,
      moduleId: mockModule.moduleId,
      batchId: mockBatch.batchId,
      materialType: "LINK",
      title: "BNF Reference Link",
      fileUrl: "https://bnf.nice.org.uk/",
      uploadedBy: 1,
      status: "ACTIVE",
      visibility: "VISIBLE",
    },
  ];

  try {
    // -------------------------------------------------------------
    // TEST 1: Listing with no filter excludes VIDEO
    // -------------------------------------------------------------
    await test("1. getMaterials() without materialType filter NEVER returns VIDEO materials", async () => {
      const results = await materialService.getMaterials({});
      assert.ok(Array.isArray(results), "Results must be an array");
      assert.strictEqual(results.length, 2, "Must return exactly 2 items (PDF and LINK)");

      const hasVideo = results.some((m) => m.materialType === "VIDEO" || m.materialId === seededVideoId);
      assert.strictEqual(hasVideo, false, "VIDEO material must not be present in results");

      const types = results.map((m) => m.materialType);
      assert.ok(types.includes("PDF"), "Results must contain PDF");
      assert.ok(types.includes("LINK"), "Results must contain LINK");
    });

    // -------------------------------------------------------------
    // TEST 2: materialType=VIDEO filter rejected with HTTP 400
    // -------------------------------------------------------------
    await test("2. getMaterials({ materialType: 'VIDEO' }) rejects with HTTP 400 and exact isolation message", async () => {
      let threw = false;
      try {
        await materialService.getMaterials({ materialType: "VIDEO" });
      } catch (err) {
        threw = true;
        assert.strictEqual(err.statusCode, 400);
        assert.strictEqual(err.message, "Video materials must be managed via the Recordings module");
      }
      assert.strictEqual(threw, true, "Must throw 400 error when materialType=VIDEO is requested");
    });

    // -------------------------------------------------------------
    // TEST 3: createMaterial with materialType: "VIDEO" rejected with HTTP 400
    // -------------------------------------------------------------
    await test("3. createMaterial with materialType='VIDEO' rejects with HTTP 400 before storage/DB operations", async () => {
      storageSpy.reset();
      const countBefore = inMemoryMaterials.length;

      let threw = false;
      try {
        await materialService.createMaterial(
          {
            moduleId: mockModule.moduleId,
            batchId: mockBatch.batchId,
            materialType: "VIDEO",
            title: "Attempted Video Upload",
            fileUrl: "https://example.com/video.mp4",
          },
          null,
          1
        );
      } catch (err) {
        threw = true;
        assert.strictEqual(err.statusCode, 400);
        assert.strictEqual(err.message, "Video materials must be managed via the Recordings module");
      }

      assert.strictEqual(threw, true, "Must throw on VIDEO creation");
      assert.strictEqual(storageSpy.uploads.length, 0, "No storage upload must be triggered");
      assert.strictEqual(inMemoryMaterials.length, countBefore, "No DB record must be inserted");
    });

    // -------------------------------------------------------------
    // TEST 4: getMaterialById for existing VIDEO rejected with HTTP 400
    // -------------------------------------------------------------
    await test("4. getMaterialById() for existing VIDEO material rejects with HTTP 400", async () => {
      let threw = false;
      try {
        await materialService.getMaterialById(seededVideoId);
      } catch (err) {
        threw = true;
        assert.strictEqual(err.statusCode, 400);
        assert.strictEqual(err.message, "Video materials must be managed via the Recordings module");
      }
      assert.strictEqual(threw, true, "Must throw when accessing VIDEO material via getMaterialById");
    });

    // -------------------------------------------------------------
    // TEST 5: getMaterialForDownload for existing VIDEO rejected with HTTP 400
    // -------------------------------------------------------------
    await test("5. getMaterialForDownload() for existing VIDEO material rejects with HTTP 400", async () => {
      let threw = false;
      try {
        await materialService.getMaterialForDownload(seededVideoId);
      } catch (err) {
        threw = true;
        assert.strictEqual(err.statusCode, 400);
        assert.strictEqual(err.message, "Video materials must be managed via the Recordings module");
      }
      assert.strictEqual(threw, true, "Must throw on getMaterialForDownload for VIDEO");
    });

    // -------------------------------------------------------------
    // TEST 6: updateMaterial targeting existing VIDEO rejected with HTTP 400
    // -------------------------------------------------------------
    await test("6. updateMaterial() targeting existing VIDEO material rejects with HTTP 400", async () => {
      storageSpy.reset();
      let threw = false;
      try {
        await materialService.updateMaterial(seededVideoId, { title: "Updated Video Title" });
      } catch (err) {
        threw = true;
        assert.strictEqual(err.statusCode, 400);
        assert.strictEqual(err.message, "Video materials must be managed via the Recordings module");
      }
      assert.strictEqual(threw, true, "Must reject update on existing VIDEO material");

      // Verify title was not modified in memory
      const videoInStore = inMemoryMaterials.find((m) => m.materialId === seededVideoId);
      assert.strictEqual(videoInStore.title, "Clinical Cardiology Lecture Recording");
      assert.strictEqual(storageSpy.uploads.length, 0, "No upload should occur");
    });

    // -------------------------------------------------------------
    // TEST 7: converting non-video material to VIDEO rejected with HTTP 400
    // -------------------------------------------------------------
    await test("7. updateMaterial() attempting to convert PDF/LINK to VIDEO rejects with HTTP 400", async () => {
      let threw = false;
      try {
        await materialService.updateMaterial(seededPdfId, { materialType: "VIDEO" });
      } catch (err) {
        threw = true;
        assert.strictEqual(err.statusCode, 400);
        assert.strictEqual(err.message, "Video materials must be managed via the Recordings module");
      }
      assert.strictEqual(threw, true, "Must reject conversion to VIDEO");

      // Verify PDF material remains PDF
      const pdfInStore = inMemoryMaterials.find((m) => m.materialId === seededPdfId);
      assert.strictEqual(pdfInStore.materialType, "PDF");
    });

    // -------------------------------------------------------------
    // TEST 8: deleteMaterial targeting existing VIDEO rejected with HTTP 400
    // -------------------------------------------------------------
    await test("8. deleteMaterial() targeting existing VIDEO material rejects with HTTP 400 and preserves record", async () => {
      storageSpy.reset();
      let threw = false;
      try {
        await materialService.deleteMaterial(seededVideoId);
      } catch (err) {
        threw = true;
        assert.strictEqual(err.statusCode, 400);
        assert.strictEqual(err.message, "Video materials must be managed via the Recordings module");
      }
      assert.strictEqual(threw, true, "Must reject deletion of VIDEO material");

      // Verify VIDEO record still exists in memory
      const videoInStore = inMemoryMaterials.find((m) => m.materialId === seededVideoId);
      assert.ok(videoInStore, "VIDEO record must remain intact in memory");
      assert.strictEqual(storageSpy.deletes.length, 0, "No storage delete must be triggered");
    });

    // -------------------------------------------------------------
    // TEST 9: PDF behavior remains completely valid
    // -------------------------------------------------------------
    await test("9. PDF material creation, retrieval, update, and deletion operate normally", async () => {
      storageSpy.reset();

      // Create PDF
      const mockPdfFile = {
        originalname: "cardiology_cheatsheet.pdf",
        mimetype: "application/pdf",
        buffer: Buffer.from("%PDF-1.4 Mock PDF Content"),
      };

      const createdPdf = await materialService.createMaterial(
        {
          moduleId: mockModule.moduleId,
          batchId: mockBatch.batchId,
          materialType: "PDF",
          title: "Cardiology Cheatsheet",
          pageCount: 5,
          status: "ACTIVE",
          visibility: "VISIBLE",
        },
        mockPdfFile,
        1
      );

      assert.strictEqual(createdPdf.materialType, "PDF");
      assert.strictEqual(createdPdf.title, "Cardiology Cheatsheet");
      assert.strictEqual(storageSpy.uploads.length, 1, "Must upload PDF to storage");

      // Get by ID
      const retrieved = await materialService.getMaterialById(createdPdf.materialId);
      assert.strictEqual(retrieved.title, "Cardiology Cheatsheet");

      // Update title
      const updated = await materialService.updateMaterial(createdPdf.materialId, {
        title: "Cardiology Cheatsheet v2",
      });
      assert.strictEqual(updated.title, "Cardiology Cheatsheet v2");

      // Delete PDF
      const deleted = await materialService.deleteMaterial(createdPdf.materialId);
      assert.strictEqual(deleted.materialId, createdPdf.materialId);
      assert.strictEqual(storageSpy.deletes.length, 1, "Must trigger storage cleanup for deleted PDF");
    });

    // -------------------------------------------------------------
    // TEST 10: DOCUMENT behavior remains completely valid
    // -------------------------------------------------------------
    await test("10. DOCUMENT material creation, retrieval, and deletion operate normally", async () => {
      storageSpy.reset();

      const mockDocFile = {
        originalname: "cardio_notes.docx",
        mimetype: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        buffer: Buffer.from("PK Mock Docx Content"),
      };

      const createdDoc = await materialService.createMaterial(
        {
          moduleId: mockModule.moduleId,
          batchId: mockBatch.batchId,
          materialType: "DOCUMENT",
          title: "Cardiology Clinical Notes DOCX",
          status: "ACTIVE",
          visibility: "VISIBLE",
        },
        mockDocFile,
        1
      );

      assert.strictEqual(createdDoc.materialType, "DOCUMENT");
      assert.strictEqual(storageSpy.uploads.length, 1, "Must upload DOCX to storage");

      // Download check
      const downloadInfo = await materialService.getMaterialForDownload(createdDoc.materialId);
      assert.ok(downloadInfo.fileUrl.includes("mock-r2"), "Download fileUrl must be valid");

      // Delete
      await materialService.deleteMaterial(createdDoc.materialId);
      assert.strictEqual(storageSpy.deletes.length, 1, "Must delete DOCX from storage");
    });

    // -------------------------------------------------------------
    // TEST 11: LINK behavior remains completely valid
    // -------------------------------------------------------------
    await test("11. LINK material creation, retrieval, and deletion operate normally (no R2 call)", async () => {
      storageSpy.reset();

      const createdLink = await materialService.createMaterial(
        {
          moduleId: mockModule.moduleId,
          batchId: mockBatch.batchId,
          materialType: "LINK",
          title: "WHO Cardiovascular Guidelines",
          fileUrl: "https://www.who.int/cardiovascular_diseases/guidelines",
          status: "ACTIVE",
          visibility: "VISIBLE",
        },
        null,
        1
      );

      assert.strictEqual(createdLink.materialType, "LINK");
      assert.strictEqual(storageSpy.uploads.length, 0, "LINK material must NOT trigger any storage upload");

      // Download check
      const downloadInfo = await materialService.getMaterialForDownload(createdLink.materialId);
      assert.strictEqual(downloadInfo.fileUrl, "https://www.who.int/cardiovascular_diseases/guidelines");

      // Delete
      await materialService.deleteMaterial(createdLink.materialId);
      assert.strictEqual(storageSpy.deletes.length, 0, "LINK material deletion must NOT trigger storage delete");
    });

  } finally {
    restoreStubs();
  }

  console.log("\n================================================================================");
  console.log(`MATERIAL ISOLATION IN-MEMORY TESTS: Passed: ${passed}, Failed: ${failed}`);
  console.log("================================================================================\n");

  if (failed > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runMaterialIsolationUnitTests();

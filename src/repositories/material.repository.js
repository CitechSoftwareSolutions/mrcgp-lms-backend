const { randomUUID } = require("crypto");
const prisma = require("../config/db");

/**
 * Retrieve a module by ID with its parent courseId
 * @param {number} moduleId
 * @returns {Promise<object|null>}
 */
async function getModuleById(moduleId) {
  return await prisma.module.findUnique({
    where: {
      moduleId,
    },
    select: {
      moduleId: true,
      courseId: true,
      moduleName: true,
      status: true,
      contentType: true,
    },
  });
}

/**
 * Retrieve a batch by ID with its parent courseId
 * @param {number} batchId
 * @returns {Promise<object|null>}
 */
async function getBatchById(batchId) {
  return await prisma.batch.findUnique({
    where: {
      batchId,
    },
    select: {
      batchId: true,
      courseId: true,
      batchName: true,
      status: true,
    },
  });
}

/**
 * Retrieve a course by ID with the fields materials validate against.
 * @param {number} courseId
 * @returns {Promise<object|null>}
 */
async function getCourseById(courseId) {
  return await prisma.course.findUnique({
    where: {
      courseId,
    },
    select: {
      courseId: true,
      courseName: true,
      durationWeeks: true,
    },
  });
}

/**
 * Create a new LectureMaterial record
 * @param {object} materialData
 * @returns {Promise<object>}
 */
async function createMaterial(materialData) {
  return await prisma.lectureMaterial.create({
    data: materialData,
    include: {
      module: {
        select: {
          moduleId: true,
          moduleName: true,
          courseId: true,
        },
      },
      batch: {
        select: {
          batchId: true,
          batchName: true,
          courseId: true,
        },
      },
      uploader: {
        select: {
          userId: true,
          fullName: true,
          email: true,
          role: true,
        },
      },
    },
  });
}

/**
 * Create one copy of a material in each of several batches, atomically: either
 * every batch gets its copy or none does. The copies share one stored file.
 * @param {object} materialData - payload without batchId
 * @param {number[]} batchIds
 * @returns {Promise<Array<object>>}
 */
async function createMaterialsForBatches(materialData, batchIds) {
  // One upload for several batches is one material to the admin: the copies
  // share an ID so later edits, toggles and deletes reach all of them.
  const copyGroupId = randomUUID();
  return await prisma.$transaction(
    batchIds.map((batchId) =>
      prisma.lectureMaterial.create({
        data: { ...materialData, batchId, copyGroupId },
        include: {
          module: { select: { moduleId: true, moduleName: true, courseId: true } },
          batch: { select: { batchId: true, batchName: true, courseId: true } },
          uploader: { select: { userId: true, fullName: true, email: true, role: true } },
        },
      })
    )
  );
}

/**
 * How many OTHER materials point at the same stored file. A file uploaded to
 * several batches at once is shared, so it may only be removed from storage
 * once no material uses it any more.
 * @param {string} fileUrl
 * @param {number} excludeMaterialId
 * @returns {Promise<number>}
 */
async function countOtherMaterialsUsingFile(fileUrl, excludeMaterialId) {
  if (!fileUrl) return 0;
  return await prisma.lectureMaterial.count({
    where: { fileUrl, materialId: { not: Number(excludeMaterialId) } },
  });
}

/**
 * Retrieve materials with filters and ordering
 * @param {object} options
 * @param {object} [options.where]
 * @param {object} [options.orderBy]
 * @param {number} [options.skip]
 * @param {number} [options.take]
 * @returns {Promise<{ total: number, materials: Array<object> }>}
 */
async function getMaterials({ where = {}, orderBy = { uploadedAt: "desc" }, skip, take } = {}) {
  const [total, materials] = await Promise.all([
    prisma.lectureMaterial.count({ where }),
    prisma.lectureMaterial.findMany({
      where,
      orderBy,
      ...(skip !== undefined && { skip }),
      ...(take !== undefined && { take }),
      include: {
        module: {
          select: {
            moduleId: true,
            moduleName: true,
            courseId: true,
          },
        },
        batch: {
          select: {
            batchId: true,
            batchName: true,
            courseId: true,
          },
        },
        uploader: {
          select: {
            userId: true,
            fullName: true,
            email: true,
          },
        },
      },
    }),
  ]);

  return { total, materials };
}

/**
 * Retrieve a single material by ID
 * @param {number} materialId
 * @returns {Promise<object|null>}
 */
async function getMaterialById(materialId) {
  return await prisma.lectureMaterial.findUnique({
    where: {
      materialId,
    },
    include: {
      module: {
        select: {
          moduleId: true,
          moduleName: true,
          courseId: true,
        },
      },
      batch: {
        select: {
          batchId: true,
          batchName: true,
          courseId: true,
        },
      },
      uploader: {
        select: {
          userId: true,
          fullName: true,
          email: true,
        },
      },
    },
  });
}

/**
 * Update an existing LectureMaterial record
 * @param {number} materialId
 * @param {object} data
 * @returns {Promise<object>}
 */
async function updateMaterial(materialId, data) {
  return await prisma.lectureMaterial.update({
    where: {
      materialId,
    },
    data,
    include: {
      module: {
        select: {
          moduleId: true,
          moduleName: true,
          courseId: true,
        },
      },
      batch: {
        select: {
          batchId: true,
          batchName: true,
          courseId: true,
        },
      },
      uploader: {
        select: {
          userId: true,
          fullName: true,
          email: true,
        },
      },
    },
  });
}

/**
 * Apply the same change to the other copies of a multi-batch material.
 * The batch is never shared: each copy keeps its own.
 *
 * @param {string} copyGroupId
 * @param {number} excludeMaterialId The copy being updated through updateMaterial
 * @param {object} data
 * @returns {Promise<number>} How many other copies changed
 */
async function updateOtherCopies(copyGroupId, excludeMaterialId, data) {
  if (!copyGroupId) return 0;
  const { batchId, ...shared } = data;
  if (Object.keys(shared).length === 0) return 0;
  const result = await prisma.lectureMaterial.updateMany({
    where: { copyGroupId, materialId: { not: Number(excludeMaterialId) } },
    data: shared,
  });
  return result.count;
}

/**
 * Delete the other copies of a multi-batch material.
 *
 * @param {string} copyGroupId
 * @param {number} excludeMaterialId The copy deleted through deleteMaterial
 * @returns {Promise<number>}
 */
async function deleteOtherCopies(copyGroupId, excludeMaterialId) {
  if (!copyGroupId) return 0;
  const result = await prisma.lectureMaterial.deleteMany({
    where: { copyGroupId, materialId: { not: Number(excludeMaterialId) } },
  });
  return result.count;
}

/**
 * The batches each copy group reaches, for labelling list rows.
 *
 * @param {string[]} copyGroupIds
 * @returns {Promise<Map<string, Array<{batchId: number, batchName: string}>>>}
 */
async function getCopyGroupBatches(copyGroupIds) {
  const ids = [...new Set(copyGroupIds.filter(Boolean))];
  if (ids.length === 0) return new Map();
  const rows = await prisma.lectureMaterial.findMany({
    where: { copyGroupId: { in: ids } },
    select: { copyGroupId: true, batch: { select: { batchId: true, batchName: true } } },
    orderBy: { materialId: "asc" },
  });
  const map = new Map();
  rows.forEach((row) => {
    if (!map.has(row.copyGroupId)) map.set(row.copyGroupId, []);
    if (row.batch) map.get(row.copyGroupId).push(row.batch);
  });
  return map;
}

/**
 * Every course with its modules (any status), in the admin's module order.
 *
 * @returns {Promise<object[]>}
 */
async function getCoursesWithModules() {
  return await prisma.course.findMany({
    select: {
      courseId: true,
      courseName: true,
      coverImageKey: true,
      status: true,
      modules: {
        // Only modules that hold materials
        where: { contentType: { in: ["MATERIALS", "BOTH"] } },
        select: { moduleId: true, parentModuleId: true, moduleName: true, moduleOrder: true, status: true },
        orderBy: [{ moduleOrder: "asc" }, { moduleId: "asc" }],
      },
    },
    orderBy: { courseName: "asc" },
  });
}

/**
 * Material counts (recordings excluded) per module, split by what the admin
 * summary shows: category, hidden or not, downloadable or not.
 *
 * @returns {Promise<Array<{ moduleId: number, category: string, visibility: string, status: string, allowDownload: boolean, _count: { _all: number } }>>}
 */
async function getModuleMaterialBreakdown() {
  return await prisma.lectureMaterial.groupBy({
    by: ["moduleId", "category", "visibility", "status", "allowDownload"],
    where: { materialType: { not: "VIDEO" } },
    _count: { _all: true },
  });
}

/**
 * Retrieve a single material by ID including dependency counts (LMS-MAT-05)
 * @param {number} materialId
 * @returns {Promise<object|null>}
 */
async function getMaterialWithDependencyCounts(materialId) {
  return await prisma.lectureMaterial.findUnique({
    where: {
      materialId,
    },
    include: {
      _count: {
        select: {
          materialProgress: true,
        },
      },
    },
  });
}

/**
 * Delete a LectureMaterial record from database (LMS-MAT-05)
 * @param {number} materialId
 * @returns {Promise<object>}
 */
async function deleteMaterial(materialId) {
  return await prisma.lectureMaterial.delete({
    where: {
      materialId,
    },
    include: {
      module: {
        select: {
          moduleId: true,
          moduleName: true,
          courseId: true,
        },
      },
      batch: {
        select: {
          batchId: true,
          batchName: true,
          courseId: true,
        },
      },
      uploader: {
        select: {
          userId: true,
          fullName: true,
          email: true,
        },
      },
    },
  });
}

module.exports = {
  createMaterialsForBatches,
  countOtherMaterialsUsingFile,
  getModuleById,
  getBatchById,
  getCourseById,
  createMaterial,
  getMaterials,
  getMaterialById,
  updateMaterial,
  getMaterialWithDependencyCounts,
  deleteMaterial,
  updateOtherCopies,
  deleteOtherCopies,
  getCopyGroupBatches,
  getCoursesWithModules,
  getModuleMaterialBreakdown,
};

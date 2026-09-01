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

module.exports = {
  getModuleById,
  getBatchById,
  createMaterial,
};

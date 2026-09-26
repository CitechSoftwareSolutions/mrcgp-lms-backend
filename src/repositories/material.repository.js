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
  getModuleById,
  getBatchById,
  getCourseById,
  createMaterial,
  getMaterials,
  getMaterialById,
  updateMaterial,
  getMaterialWithDependencyCounts,
  deleteMaterial,
};

const prisma = require("../config/db");

/**
 * Create a new batch record in the database
 * @param {object} batchData
 * @returns {Promise<object>}
 */
async function createBatch(batchData) {
  return await prisma.batch.create({
    data: batchData,
  });
}

/**
 * Retrieve a course by courseId to verify existence
 * @param {number} courseId
 * @returns {Promise<object|null>}
 */
async function getCourseById(courseId) {
  return await prisma.course.findUnique({
    where: {
      courseId,
    },
  });
}

/**
 * Retrieve batches matching query filters and ordering
 * @param {object} options
 * @param {object} [options.where]
 * @param {object} [options.orderBy]
 * @returns {Promise<Array<object>>}
 */
async function getBatches({ where = {}, orderBy = { createdAt: "desc" } } = {}) {
  return await prisma.batch.findMany({
    where,
    orderBy,
    include: {
      course: {
        select: {
          courseId: true,
          courseName: true,
        },
      },
    },
  });
}

/**
 * Retrieve a single batch by ID
 * @param {number} batchId
 * @returns {Promise<object|null>}
 */
async function getBatchById(batchId) {
  return await prisma.batch.findUnique({
    where: {
      batchId,
    },
    include: {
      course: {
        select: {
          courseId: true,
          courseName: true,
          price: true,
          durationWeeks: true,
          status: true,
        },
      },
    },
  });
}

/**
 * Delete a batch by ID
 * @param {number} batchId
 * @returns {Promise<object>}
 */
async function deleteBatch(batchId) {
  return await prisma.batch.delete({
    where: {
      batchId,
    },
  });
}

/**
 * Get batch with counts of related dependent records
 * @param {number} batchId
 * @returns {Promise<object|null>}
 */
async function getBatchWithDependencyCounts(batchId) {
  return await prisma.batch.findUnique({
    where: { batchId },
    select: {
      batchId: true,
      batchName: true,
      _count: {
        select: {
          enrollments: true,
          lectureMaterials: true,
          exams: true,
          assignments: true,
          attendanceSessions: true,
          lecturerAssignments: true,
        },
      },
    },
  });
}

module.exports = {
  createBatch,
  getCourseById,
  getBatches,
  getBatchById,
  deleteBatch,
  getBatchWithDependencyCounts,
};

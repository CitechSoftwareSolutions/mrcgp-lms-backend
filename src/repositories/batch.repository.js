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

module.exports = {
  createBatch,
  getCourseById,
};

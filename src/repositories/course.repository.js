const prisma = require("../config/db");

/**
 * Create a new course record in the database
 * @param {object} courseData
 * @returns {Promise<object>}
 */
async function createCourse(courseData) {
  return await prisma.course.create({
    data: courseData,
  });
}

/**
 * Retrieve courses matching query filters and ordering
 * @param {object} options
 * @param {object} [options.where]
 * @param {object} [options.orderBy]
 * @returns {Promise<Array<object>>}
 */
async function getCourses({ where = {}, orderBy = { createdAt: "desc" } } = {}) {
  return await prisma.course.findMany({
    where,
    orderBy,
  });
}

/**
 * Retrieve a single course by its ID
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
 * Update an existing course record
 * @param {number} courseId
 * @param {object} courseData
 * @returns {Promise<object>}
 */
async function updateCourse(courseId, courseData) {
  return await prisma.course.update({
    where: {
      courseId,
    },
    data: courseData,
  });
}

module.exports = {
  createCourse,
  getCourses,
  getCourseById,
  updateCourse,
};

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
    include: {
      batches: true,
      _count: {
        select: { batches: true },
      },
    },
  });
}

/**
 * Retrieve all courses with optional filtering (alias for getCourses)
 * @param {object} filters
 * @returns {Promise<Array>}
 */
async function getAllCourses(filters = {}) {
  const where = {};
  if (filters.status) where.status = filters.status;
  if (filters.search) {
    where.courseName = { contains: filters.search, mode: "insensitive" };
  }
  return await getCourses({ where });
}

/**
 * Retrieve a single course by its ID
 * @param {number} courseId
 * @returns {Promise<object|null>}
 */
async function getCourseById(courseId) {
  return await prisma.course.findUnique({
    where: {
      courseId: Number(courseId),
    },
    include: {
      batches: true,
      _count: {
        select: { batches: true },
      },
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
      courseId: Number(courseId),
    },
    data: courseData,
  });
}

/**
 * Delete a course by ID
 * @param {number} courseId
 * @returns {Promise<object>}
 */
async function deleteCourse(courseId) {
  return await prisma.course.delete({
    where: {
      courseId: Number(courseId),
    },
  });
}

/**
 * Get course with counts of related dependent records
 * @param {number} courseId
 * @returns {Promise<object|null>}
 */
async function getCourseWithDependencyCounts(courseId) {
  return await prisma.course.findUnique({
    where: { courseId: Number(courseId) },
    select: {
      courseId: true,
      courseName: true,
      _count: {
        select: {
          batches: true,
          modules: true,
          questionBank: true,
          paymentPlans: true,
          lecturerAssignments: true,
        },
      },
    },
  });
}

module.exports = {
  createCourse,
  getCourses,
  getAllCourses,
  getCourseById,
  updateCourse,
  deleteCourse,
  getCourseWithDependencyCounts,
};

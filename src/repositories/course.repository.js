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
 * Retrieve all courses with optional filtering
 * @param {object} filters
 * @returns {Promise<Array>}
 */
async function getAllCourses(filters = {}) {
  const where = {};
  if (filters.status) where.status = filters.status;
  if (filters.search) {
    where.courseName = { contains: filters.search, mode: "insensitive" };
  }
  return await prisma.course.findMany({
    where,
    include: {
      batches: true,
      _count: {
        select: { batches: true },
      },
    },
    orderBy: { createdAt: "desc" },
  });
}

/**
 * Find course by ID
 * @param {number} courseId
 * @returns {Promise<object|null>}
 */
async function getCourseById(courseId) {
  return await prisma.course.findUnique({
    where: { courseId: Number(courseId) },
    include: {
      batches: true,
      _count: {
        select: { batches: true },
      },
    },
  });
}

module.exports = {
  createCourse,
  getAllCourses,
  getCourseById,
};


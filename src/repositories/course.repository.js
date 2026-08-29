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

module.exports = {
  createCourse,
};

const courseService = require("../services/course.service");

/**
 * Controller to handle course creation
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
async function createCourse(req, res, next) {
  try {
    const course = await courseService.createCourse(req.body);

    return res.status(201).json({
      success: true,
      message: "Course created successfully",
      data: course,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    // Handle potential Prisma unique constraint errors (P2002)
    if (error.code === "P2002") {
      return res.status(409).json({
        success: false,
        message: "A course with conflicting unique attributes already exists",
      });
    }

    // Centralized/unhandled error handling
    console.error("Error creating course:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
}

/**
 * Controller to list courses
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
async function getCourses(req, res, next) {
  try {
    const courses = await courseService.getAllCourses(req.query);
    return res.status(200).json({
      success: true,
      count: courses.length,
      data: courses,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Controller to get course by ID
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
async function getCourseById(req, res, next) {
  try {
    const course = await courseService.getCourseById(req.params.id);
    return res.status(200).json({
      success: true,
      data: course,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }
    next(error);
  }
}

module.exports = {
  createCourse,
  getCourses,
  getCourseById,
};


const courseService = require("../services/course.service");

/**
 * Controller to handle course creation (LMS-COURSE-01)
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
 * Controller to handle listing and filtering courses (LMS-COURSE-02)
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
async function getCourses(req, res, next) {
  try {
    const courses = await courseService.getCourses(req.query);

    return res.status(200).json({
      success: true,
      message: "Courses retrieved successfully",
      data: courses,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Error retrieving courses:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
}

/**
 * Controller to handle retrieving a single course by ID (LMS-COURSE-02)
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
async function getCourseById(req, res, next) {
  try {
    const course = await courseService.getCourseById(req.params.courseId);

    return res.status(200).json({
      success: true,
      message: "Course retrieved successfully",
      data: course,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Error retrieving course details:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
}

module.exports = {
  createCourse,
  getCourses,
  getCourseById,
};

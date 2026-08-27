const studentService = require("../services/student.service");

/**
 * Controller to handle student registration
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
async function registerStudent(req, res, next) {
  try {
    const data = await studentService.registerStudent(req.body);

    return res.status(201).json({
      success: true,
      message: "Student registered successfully",
      data,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    // Handle Prisma unique constraint violation
    if (error.code === "P2002") {
      return res.status(409).json({
        success: false,
        message: "An account with conflicting unique details already exists",
      });
    }

    console.error("Error in student registration:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error during registration",
    });
  }
}

module.exports = {
  registerStudent,
};


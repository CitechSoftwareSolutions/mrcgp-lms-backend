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

/**
 * Controller to handle student listing, searching, and filtering
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
async function getStudents(req, res, next) {
  try {
    const result = await studentService.getStudents(req.query);

    return res.status(200).json({
      success: true,
      message: "Students fetched successfully",
      data: result.students,
      pagination: result.pagination,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Error fetching students:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error while fetching students",
    });
  }
}

/**
 * Controller to handle fetching single student profile by ID
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
async function getStudentById(req, res, next) {
  try {
    const student = await studentService.getStudentById(req.params.id, req.user);

    return res.status(200).json({
      success: true,
      message: "Student details fetched successfully",
      data: student,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Error fetching student details:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error while fetching student details",
    });
  }
}

/**
 * Controller to handle updating student profile data
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
async function updateStudent(req, res, next) {
  try {
    const updatedStudent = await studentService.updateStudent(req.params.id, req.body, req.user);

    return res.status(200).json({
      success: true,
      message: "Student updated successfully",
      data: updatedStudent,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    if (error.code === "P2002") {
      return res.status(409).json({
        success: false,
        message: "An account with conflicting unique details already exists",
      });
    }

    console.error("Error updating student details:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error while updating student details",
    });
  }
}

/**
 * Controller to handle student deletion
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
async function deleteStudent(req, res, next) {
  try {
    const deletedStudent = await studentService.deleteStudent(req.params.id);

    return res.status(200).json({
      success: true,
      message: "Student deleted successfully",
      data: deletedStudent,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Error deleting student:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error while deleting student",
    });
  }
}

module.exports = {
  registerStudent,
  getStudents,
  getStudentById,
  updateStudent,
  deleteStudent,
};

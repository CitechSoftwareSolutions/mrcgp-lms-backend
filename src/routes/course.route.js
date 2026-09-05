const express = require("express");
const courseController = require("../controllers/course.controller");
const { authenticateToken, requireAdmin, authorizeRoles } = require("../middleware/auth.middleware");

const router = express.Router();

// GET /api/courses - Authenticated users (Admin, Instructor, Student)
router.get("/", authenticateToken, courseController.getCourses);

// POST /api/courses - Authenticated, ADMIN-only (LMS-COURSE-01)
router.post("/", authenticateToken, requireAdmin, courseController.createCourse);

// GET /api/courses/:courseId - Authenticated users
router.get("/:courseId", authenticateToken, courseController.getCourseById);

// PATCH /api/courses/:courseId - Authenticated, ADMIN-only (LMS-COURSE-03)
router.patch("/:courseId", authenticateToken, requireAdmin, courseController.updateCourse);

// DELETE /api/courses/:courseId - Authenticated, ADMIN-only (LMS-COURSE-04)
router.delete("/:courseId", authenticateToken, requireAdmin, courseController.deleteCourse);

module.exports = router;

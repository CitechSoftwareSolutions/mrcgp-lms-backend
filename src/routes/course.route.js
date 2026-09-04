
const express = require("express");
const courseController = require("../controllers/course.controller");
const { authenticateToken, requireAdmin } = require("../middleware/auth.middleware");

const router = express.Router();

// GET /api/courses - Authenticated users (Admin, Instructor, Student)
router.get("/", authenticateToken, courseController.getCourses);

// GET /api/courses/:id - Authenticated users (Admin, Instructor, Student)
router.get("/:id", authenticateToken, courseController.getCourseById);

// POST /api/courses - Authenticated, ADMIN-only
router.post(
  "/",
  authenticateToken,
  requireAdmin,
  courseController.createCourse
);

module.exports = router;


const express = require("express");
const courseController = require("../controllers/course.controller");
const { authenticateToken, authorizeRoles } = require("../middleware/auth.middleware");

const router = express.Router();

// POST /api/courses - Authenticated, ADMIN-only (LMS-COURSE-01)
router.post(
  "/",
  authenticateToken,
  authorizeRoles("ADMIN"),
  courseController.createCourse
);

// GET /api/courses - Authenticated, ADMIN-only (LMS-COURSE-02)
router.get(
  "/",
  authenticateToken,
  authorizeRoles("ADMIN"),
  courseController.getCourses
);

// GET /api/courses/:courseId - Authenticated, ADMIN-only (LMS-COURSE-02)
router.get(
  "/:courseId",
  authenticateToken,
  authorizeRoles("ADMIN"),
  courseController.getCourseById
);

// PATCH /api/courses/:courseId - Authenticated, ADMIN-only (LMS-COURSE-03)
router.patch(
  "/:courseId",
  authenticateToken,
  authorizeRoles("ADMIN"),
  courseController.updateCourse
);

// DELETE /api/courses/:courseId - Authenticated, ADMIN-only (LMS-COURSE-04)
router.delete(
  "/:courseId",
  authenticateToken,
  authorizeRoles("ADMIN"),
  courseController.deleteCourse
);

module.exports = router;

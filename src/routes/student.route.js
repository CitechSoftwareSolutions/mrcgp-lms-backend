const express = require("express");
const studentController = require("../controllers/student.controller");
const { authenticateToken, authorizeRoles } = require("../middleware/auth.middleware");

const router = express.Router();

// POST /api/students/register - Public student/doctor registration
router.post("/register", studentController.registerStudent);

// GET /api/students - List, search, and filter students (ADMIN and INSTRUCTOR)
router.get(
  "/",
  authenticateToken,
  authorizeRoles("ADMIN", "INSTRUCTOR"),
  studentController.getStudents
);

// GET /api/students/:id - Get student details by ID (ADMIN, INSTRUCTOR, or Self)
router.get(
  "/:id",
  authenticateToken,
  studentController.getStudentById
);

// PUT /api/students/:id - Update student profile (ADMIN or Self)
router.put(
  "/:id",
  authenticateToken,
  studentController.updateStudent
);

// PATCH /api/students/:id - Partially update student profile (ADMIN or Self)
router.patch(
  "/:id",
  authenticateToken,
  studentController.updateStudent
);

// DELETE /api/students/:id - Delete student account (ADMIN only)
router.delete(
  "/:id",
  authenticateToken,
  authorizeRoles("ADMIN"),
  studentController.deleteStudent
);

module.exports = router;

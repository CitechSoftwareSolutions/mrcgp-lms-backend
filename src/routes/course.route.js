const express = require("express");
const courseController = require("../controllers/course.controller");
const { authenticateToken, authorizeRoles } = require("../middleware/auth.middleware");

const router = express.Router();

// POST /api/courses - Authenticated, ADMIN-only
router.post(
  "/",
  authenticateToken,
  authorizeRoles("ADMIN"),
  courseController.createCourse
);

module.exports = router;

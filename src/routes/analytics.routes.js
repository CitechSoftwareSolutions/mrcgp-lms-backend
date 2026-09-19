const express = require("express");
const { requireOwnStudent, requireAdminAccess } = require("../middleware/studentAccess");

const router = express.Router();

const own = requireOwnStudent({ params: "student_id" });
const {
  getStudentModuleStrength,
  getStudentFinalMockTrend,
  getCohortModuleStrength,
} = require("../controllers/analytics.controller");

// Student analytics
router.get("/students/:student_id/analytics/module-strength", ...own, getStudentModuleStrength);
router.get("/students/:student_id/analytics/final-mock-trend", ...own, getStudentFinalMockTrend);

// Admin cohort analytics
router.get("/admin/courses/:course_id/analytics/cohort-module-strength", ...requireAdminAccess, getCohortModuleStrength);

module.exports = router;

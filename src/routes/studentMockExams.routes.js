const express = require("express");
const { requireOwnStudent, requireAdminAccess } = require("../middleware/studentAccess");

const router = express.Router();

const own = requireOwnStudent({ params: "student_id" });
// Attempts are checked against their owner inside the controller
const signedIn = requireOwnStudent({});
const {
  createMockExam,
  submitMockExamAttempt,
  getMockExamAttempt,
  getFinalMockStatus,
  resetFinalMockAccess,
  setFinalExamCutoff,
  getFinalExamCutoff,
} = require("../controllers/studentMockExams.controller");
const { validateMockExamCreate } = require("../middleware/validateMockExamCreate");

// Student mock exams creation and status
router.post("/students/:student_id/mock-exams", ...own, validateMockExamCreate, createMockExam);
router.get("/students/:student_id/final-mock-status", ...own, getFinalMockStatus);

// Mock exam attempts submission and review
router.post("/mock-exams/attempts/:attempt_id/submit", ...signedIn, submitMockExamAttempt);
router.get("/mock-exams/attempts/:attempt_id", ...signedIn, getMockExamAttempt);

// Admin controls: Reset attempts & Cutoff configuration
router.put("/admin/students/:student_id/final-mock-access/reset", ...requireAdminAccess, resetFinalMockAccess);
router.post("/admin/courses/:course_id/final-exam-cutoff", ...requireAdminAccess, setFinalExamCutoff);
router.get("/admin/courses/:course_id/final-exam-cutoff", ...requireAdminAccess, getFinalExamCutoff);

module.exports = router;

const express = require("express");
const router = express.Router();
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
router.post("/students/:student_id/mock-exams", validateMockExamCreate, createMockExam);
router.get("/students/:student_id/final-mock-status", getFinalMockStatus);

// Mock exam attempts submission and review
router.post("/mock-exams/attempts/:attempt_id/submit", submitMockExamAttempt);
router.get("/mock-exams/attempts/:attempt_id", getMockExamAttempt);

// Admin controls: Reset attempts & Cutoff configuration
router.put("/admin/students/:student_id/final-mock-access/reset", resetFinalMockAccess);
router.post("/admin/courses/:course_id/final-exam-cutoff", setFinalExamCutoff);
router.get("/admin/courses/:course_id/final-exam-cutoff", getFinalExamCutoff);

module.exports = router;

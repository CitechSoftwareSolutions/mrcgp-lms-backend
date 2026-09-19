const express = require("express");
const { requireOwnStudent } = require("../middleware/studentAccess");

const router = express.Router();

// A student may only use their own quizzes; the id in the URL must be theirs
const own = requireOwnStudent({ params: "studentId" });
const {
  listStudentQuizzes,
  startQuizAttempt,
  getQuizAttempt,
  saveQuizAnswer,
  submitQuiz,
  getQuizResults,
} = require("../controllers/studentQuizzes.controller");

router.get("/:studentId/quizzes", ...own, listStudentQuizzes);
router.post("/:studentId/quizzes/:quizId/start", ...own, startQuizAttempt);
router.get("/:studentId/quizzes/:quizId/attempt", ...own, getQuizAttempt);
router.post("/:studentId/quizzes/:quizId/answer", ...own, saveQuizAnswer);
router.post("/:studentId/quizzes/:quizId/submit", ...own, submitQuiz);
router.get("/:studentId/quizzes/:quizId/results", ...own, getQuizResults);

module.exports = router;

const express = require("express");
const { getPracticeQuestions, checkPracticeQuestion } = require("../controllers/practiceQuestions.controller");
const { validatePracticeCheck } = require("../middleware/validatePracticeCheck");

const { requireOwnStudent } = require("../middleware/studentAccess");

const router = express.Router();

const own = requireOwnStudent({ params: "student_id" });
const ownBody = requireOwnStudent({ body: "student_id" });

router.get("/students/:student_id/practice-questions", ...own, getPracticeQuestions);
router.post("/practice-questions/:question_id/check", ...ownBody, validatePracticeCheck, checkPracticeQuestion);

module.exports = router;
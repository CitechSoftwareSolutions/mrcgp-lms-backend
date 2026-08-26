const express = require("express");
const router = express.Router();

const { createQuestion, listQuestions } = require("./controllers/Questionbank.controller");
const { validateCreateQuestion } = require("../repositories/Validatequestion");
// const { requireAuth, requireRole } = require("../middleware/auth"); // wire up to your existing auth

router.post(
    "/courses/:course_id/question-bank",
    // requireAuth, requireRole(["admin", "lecturer"]),
    validateCreateQuestion,
    createQuestion
);

router.get(
    "/courses/:course_id/question-bank",
    // requireAuth, requireRole(["admin", "lecturer"]),
    listQuestions
);

module.exports = router;
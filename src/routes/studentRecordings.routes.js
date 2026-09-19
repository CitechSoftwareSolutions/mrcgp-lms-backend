const express = require("express");
const { requireOwnStudent } = require("../middleware/studentAccess");

const router = express.Router();

// The student portal acts as the signed-in student; a student_id that is not theirs is refused
const own = requireOwnStudent({ query: "student_id", body: "student_id" });
const {
  getStudentRecordings,
  getStudentRecordingById,
  saveStudentRecordingProgress,
} = require("../controllers/studentRecordings.controller");

router.get("/recordings", ...own, getStudentRecordings);
router.get("/recordings/:id", ...own, getStudentRecordingById);
router.post("/recordings/:id/progress", ...own, saveStudentRecordingProgress);

module.exports = router;

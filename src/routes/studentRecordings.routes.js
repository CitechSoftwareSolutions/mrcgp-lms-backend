const express = require("express");
const router = express.Router();
const {
  getStudentRecordings,
  getStudentRecordingById,
  saveStudentRecordingProgress,
} = require("../controllers/studentRecordings.controller");

router.get("/recordings", getStudentRecordings);
router.get("/recordings/:id", getStudentRecordingById);
router.post("/recordings/:id/progress", saveStudentRecordingProgress);

module.exports = router;

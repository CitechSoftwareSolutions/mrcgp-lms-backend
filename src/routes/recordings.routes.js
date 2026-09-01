const express = require("express");
const router = express.Router();
const {
  listRecordings,
  getRecordingById,
  createRecording,
  updateRecording,
  deleteRecording,
} = require("../controllers/recordings.controller");

router.get("/", listRecordings);
router.get("/:id", getRecordingById);
router.post("/", createRecording);
router.put("/:id", updateRecording);
router.delete("/:id", deleteRecording);

module.exports = router;

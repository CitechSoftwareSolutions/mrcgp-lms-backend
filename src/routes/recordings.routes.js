const express = require("express");
const router = express.Router();
const { authenticateToken, requireAdmin } = require("../middleware/auth.middleware");
const {
  getVideoDetails,
  startRecordingUpload,
  abortRecordingUpload,
  getRecordingOverview,
  listRecordings,
  getRecordingById,
  createRecording,
  updateRecording,
  deleteRecording,
} = require("../controllers/recordings.controller");

// Recording management is for administrators only
router.get("/", authenticateToken, requireAdmin, listRecordings);
// Declared before /:id so "overview" is not read as a recording ID
router.get("/overview", authenticateToken, requireAdmin, getRecordingOverview);
router.get("/video-details", authenticateToken, requireAdmin, getVideoDetails);
// The name LMS pages opened before the last release still use
router.get("/vimeo-details", authenticateToken, requireAdmin, getVideoDetails);
router.post("/uploads", authenticateToken, requireAdmin, startRecordingUpload);
router.post("/uploads/abort", authenticateToken, requireAdmin, abortRecordingUpload);
router.get("/:id", authenticateToken, requireAdmin, getRecordingById);
router.post("/", authenticateToken, requireAdmin, createRecording);
router.put("/:id", authenticateToken, requireAdmin, updateRecording);
router.delete("/:id", authenticateToken, requireAdmin, deleteRecording);

module.exports = router;

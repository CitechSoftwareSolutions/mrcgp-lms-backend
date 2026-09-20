const express = require("express");
const router = express.Router();
const { authenticateToken, requireAdmin } = require("../middleware/auth.middleware");
const {
  listRecordings,
  getRecordingById,
  createRecording,
  updateRecording,
  deleteRecording,
} = require("../controllers/recordings.controller");

// Recording management is for administrators only
router.get("/", authenticateToken, requireAdmin, listRecordings);
router.get("/:id", authenticateToken, requireAdmin, getRecordingById);
router.post("/", authenticateToken, requireAdmin, createRecording);
router.put("/:id", authenticateToken, requireAdmin, updateRecording);
router.delete("/:id", authenticateToken, requireAdmin, deleteRecording);

module.exports = router;

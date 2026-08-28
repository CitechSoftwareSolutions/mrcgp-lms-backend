const express = require("express");
const batchController = require("../controllers/batch.controller");
const { authenticateToken, authorizeRoles } = require("../middleware/auth.middleware");

const router = express.Router();

// POST /api/batches - Authenticated, ADMIN-only (LMS-BATCH-01)
router.post(
  "/",
  authenticateToken,
  authorizeRoles("ADMIN"),
  batchController.createBatch
);

module.exports = router;

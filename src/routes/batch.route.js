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

// GET /api/batches - Authenticated, ADMIN-only (LMS-BATCH-02)
router.get(
  "/",
  authenticateToken,
  authorizeRoles("ADMIN"),
  batchController.getBatches
);

// GET /api/batches/:batchId - Authenticated, ADMIN-only (LMS-BATCH-02)
router.get(
  "/:batchId",
  authenticateToken,
  authorizeRoles("ADMIN"),
  batchController.getBatchById
);

// DELETE /api/batches/:batchId - Authenticated, ADMIN-only (LMS-BATCH-04)
router.delete(
  "/:batchId",
  authenticateToken,
  authorizeRoles("ADMIN"),
  batchController.deleteBatch
);

module.exports = router;

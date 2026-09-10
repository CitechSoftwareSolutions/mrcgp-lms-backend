const express = require("express");
const adminController = require("../controllers/admin.controller");
const { authenticateToken, requireAdmin } = require("../middleware/auth.middleware");

const router = express.Router();

// GET /api/admin/dashboard - Authenticated ADMIN only
router.get("/dashboard", authenticateToken, requireAdmin, adminController.getAdminDashboard);

module.exports = router;

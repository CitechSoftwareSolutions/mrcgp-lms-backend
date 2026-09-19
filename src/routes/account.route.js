const express = require("express");
const settingsController = require("../controllers/settings.controller");
const { authenticateToken } = require("../middleware/auth.middleware");

/**
 * Settings every signed-in user may read. (A student's own profile, security and
 * preferences live under /api/students/settings; the admin's under /api/admin/settings.)
 */
const router = express.Router();

router.use(authenticateToken);

// Branding, date format and currency: nothing sensitive
router.get("/system", settingsController.getPublicSettings);

module.exports = router;

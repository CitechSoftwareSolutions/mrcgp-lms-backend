const express = require("express");
const authController = require("../controllers/auth.controller");
const { authenticateToken } = require("../middleware/auth.middleware");

const router = express.Router();

// POST /api/auth/login - Public user authentication
router.post("/login", authController.login);

// GET /api/auth/me - Get current logged-in user profile
router.get("/me", authenticateToken, authController.getMe);

module.exports = router;

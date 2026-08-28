const express = require("express");
const authController = require("../controllers/auth.controller");
const { authenticateToken } = require("../middleware/auth.middleware");

const router = express.Router();

// POST /api/auth/login - Public user authentication
router.post("/login", authController.login);

// POST /api/auth/refresh - Refresh access token using refresh token
router.post("/refresh", authController.refreshToken);

// POST /api/auth/logout - Public / Authenticated logout session termination
router.post("/logout", authController.logout);

// GET /api/auth/me - Get current logged-in user profile
router.get("/me", authenticateToken, authController.getMe);

module.exports = router;

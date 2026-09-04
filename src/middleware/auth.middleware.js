const jwt = require("jsonwebtoken");
const { JWT_ACCESS_SECRET } = require("../config/env");

/**
 * Verify JWT token using secret
 * @param {string} token
 * @param {string} secret
 * @returns {object|null}
 */
function verifyToken(token, secret = JWT_ACCESS_SECRET) {
  try {
    if (!secret || !token || typeof token !== "string") return null;
    return jwt.verify(token, secret);
  } catch {
    return null;
  }
}

/**
 * Create JWT token helper
 * @param {object} payload
 * @param {string} secret
 * @param {number} expiresInSeconds
 * @returns {string}
 */
function createToken(payload, secret = JWT_ACCESS_SECRET, expiresInSeconds = 900) {
  if (!secret) {
    throw new Error("JWT_ACCESS_SECRET environment variable is required to create tokens.");
  }
  return jwt.sign(payload, secret, { expiresIn: expiresInSeconds });
}

/**
 * Express middleware to authenticate Bearer token
 */
function authenticateToken(req, res, next) {
  const authHeader = req.headers["authorization"] || req.headers["Authorization"] || (req.get && req.get("authorization"));
  if (!authHeader) {
    return res.status(401).json({
      success: false,
      status: "fail",
      message: "Access token is required",
    });
  }

  const parts = authHeader.split(" ");
  if (parts.length !== 2 || parts[0].toLowerCase() !== "bearer") {
    return res.status(401).json({
      success: false,
      status: "fail",
      message: "Invalid authorization header format. Expected 'Bearer <token>'",
    });
  }

  const token = parts[1];
  const decoded = verifyToken(token);

  if (!decoded) {
    return res.status(401).json({
      success: false,
      status: "fail",
      message: "Invalid or expired token",
    });
  }

  req.user = decoded;
  next();
}

/**
 * Express middleware for Role-Based Access Control (RBAC)
 * @param  {...string} allowedRoles
 */
function authorizeRoles(...allowedRoles) {
  const normalizedAllowed = allowedRoles.map((role) => String(role).toUpperCase());

  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        status: "fail",
        message: "Authentication required",
      });
    }

    const userRole = typeof req.user.role === "string" ? req.user.role.toUpperCase() : "";

    if (!normalizedAllowed.includes(userRole)) {
      return res.status(403).json({
        success: false,
        status: "fail",
        message: "Access denied: insufficient permissions",
      });
    }

    next();
  };
}

module.exports = {
  authenticateToken,
  authenticate: authenticateToken,
  authorizeRoles,
  authorize: authorizeRoles,
  requireAdmin: authorizeRoles("ADMIN"),
  verifyToken,
  createToken,
};

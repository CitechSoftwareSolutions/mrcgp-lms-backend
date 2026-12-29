const prisma = require("../config/db");
const { verifyToken } = require("./auth.middleware");
const { managerMayUse } = require("../config/staffPermissions");

/** Reached without a staff login, or with its own checks */
const OPEN_PATHS = /^\/(public|auth|health|website)(\/|$)/i;

/**
 * Runs before every /api router. Staff (super admin, admin, manager) are checked against
 * the database on each request, so removing an area or switching an account off works at
 * once instead of when their token expires. Everyone else passes straight through.
 */
async function staffAccess(req, res, next) {
  try {
    if (OPEN_PATHS.test(req.path)) return next();
    const [scheme, token] = String(req.headers.authorization || "").split(" ");
    const claims = scheme.toLowerCase() === "bearer" && token ? verifyToken(token) : null;
    if (!claims?.staffRole) return next();

    const user = await prisma.user.findUnique({
      where: { userId: claims.userId },
      select: { role: true, status: true, staffPermissions: true },
    });
    if (!user || user.status !== "ACTIVE" || user.role !== claims.staffRole) {
      return res.status(401).json({
        success: false,
        status: "fail",
        message: "Your access has changed. Please sign in again.",
      });
    }
    if (user.role === "MANAGER" && !managerMayUse(req.method, req.path, user.staffPermissions)) {
      return res.status(403).json({
        success: false,
        status: "fail",
        message: "Your account does not have access to this area. Please ask the super admin.",
      });
    }
    next();
  } catch (error) {
    next(error);
  }
}

module.exports = { staffAccess };

const prisma = require("../config/db");
const { authenticateToken, authorizeRoles } = require("./auth.middleware");

/**
 * The student a signed-in STUDENT account belongs to. New tokens carry the id;
 * older ones only carry the user id, so fall back to a lookup.
 */
async function resolveTokenStudentId(user) {
  if (user?.studentId) return Number(user.studentId);
  if (user?.role !== "STUDENT" || !user.userId) return null;
  const student = await prisma.student.findUnique({
    where: { userId: user.userId },
    select: { studentId: true },
  });
  return student ? student.studentId : null;
}

const forbidden = (res, message) =>
  res.status(403).json({
    success: false,
    status: "fail",
    data: null,
    message,
  });

/**
 * Routes that act on ONE student's data must be signed in, and a student may
 * only ever act on their own. Admins may act on any student.
 *
 * `where` names where the route carries the student id, e.g.
 * `{ params: "studentId" }` or `{ body: "student_id", query: "student_id" }`.
 * Routes that carry no id at all (the student portal) simply act as the
 * signed-in student. After this runs `req.studentId` is the student to use
 * (null for an admin who did not name one) and it must be preferred over
 * anything else in the request.
 *
 * @param {{ params?: string, body?: string, query?: string }} [where]
 * @returns {import("express").RequestHandler[]}
 */
function requireOwnStudent(where = {}) {
  const guard = async (req, res, next) => {
    try {
      const requested = [];
      const sources = { params: req.params, body: req.body, query: req.query };
      for (const [source, key] of Object.entries(where)) {
        const raw = sources[source]?.[key];
        if (raw !== undefined && raw !== null && raw !== "") requested.push(Number(raw));
      }

      if (req.user.role === "ADMIN") {
        req.studentId = requested.length > 0 && Number.isInteger(requested[0]) ? requested[0] : null;
        return next();
      }

      if (req.user.role !== "STUDENT") {
        return forbidden(res, "Access denied: this area is for students");
      }

      const ownId = await resolveTokenStudentId(req.user);
      if (!ownId) return forbidden(res, "No student profile is linked to this account");

      if (requested.some((id) => id !== ownId)) {
        return forbidden(res, "Access denied: you can only use your own student account");
      }

      req.studentId = ownId;
      return next();
    } catch (error) {
      return next(error);
    }
  };

  return [authenticateToken, guard];
}

/** Signed-in students only (the id is taken from the token, never the request) */
const requireStudentSelf = () => requireOwnStudent({});

/** Admin-only routes that used to be open to anyone */
const requireAdminAccess = [authenticateToken, authorizeRoles("ADMIN")];

module.exports = {
  resolveTokenStudentId,
  requireOwnStudent,
  requireStudentSelf,
  requireAdminAccess,
};

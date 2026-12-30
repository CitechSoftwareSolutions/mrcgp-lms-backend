const prisma = require("../config/db");
const liveClassService = require("../services/liveClass.service");

/** GET /api/students/live-classes - the signed-in student's own online class links */
async function listMyLiveClasses(req, res) {
  try {
    const student =
      req.user.role === "STUDENT"
        ? await prisma.student.findUnique({ where: { userId: Number(req.user.userId) }, select: { studentId: true } })
        : null;
    if (!student) {
      return res.status(403).json({ success: false, message: "A student account is required to view live classes" });
    }
    res.set("Cache-Control", "no-store");
    return res.json({ success: true, data: await liveClassService.listForStudent(student.studentId) });
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
    console.error("Error listing live classes:", error);
    return res.status(500).json({ success: false, message: "Failed to load live classes" });
  }
}

module.exports = { listMyLiveClasses };

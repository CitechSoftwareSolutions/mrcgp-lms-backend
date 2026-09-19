const prisma = require("../config/db");
const { listOpenCourses } = require("../utils/courseAccess");

async function listCourses(req, res) {
  try {
    const courses = await prisma.course.findMany({
      where: { status: "ACTIVE" },
      orderBy: { courseId: "asc" },
    });

    return res.json({
      success: true,
      data: courses.map((c) => ({
        course_id: c.courseId,
        course_name: c.courseName,
        description: c.description,
        price: c.price,
        duration_weeks: c.durationWeeks,
        status: c.status,
      })),
    });
  } catch (err) {
    console.error("listCourses error:", err);
    return res.status(500).json({ success: false, data: null, message: "Failed to fetch courses" });
  }
}

async function listCourseModules(req, res) {
  const courseId = Number(req.params.course_id);

  try {
    const modules = await prisma.module.findMany({
      where: { courseId, status: "ACTIVE" },
      orderBy: { moduleOrder: "asc" },
    });

    return res.json({
      success: true,
      data: modules.map((m) => ({
        module_id: m.moduleId,
        course_id: m.courseId,
        module_name: m.moduleName,
        module_order: m.moduleOrder,
        description: m.description,
      })),
    });
  } catch (err) {
    console.error("listCourseModules error:", err);
    return res.status(500).json({ success: false, data: null, message: "Failed to fetch modules" });
  }
}

/**
 * GET /api/students/:student_id/courses
 * The courses a student is enrolled in and may study (not the whole catalogue)
 */
async function listStudentCourses(req, res) {
  const studentId = Number(req.studentId || req.params.student_id);
  if (!Number.isInteger(studentId) || studentId < 1) {
    return res.status(422).json({ success: false, data: null, message: "A valid student is required" });
  }

  try {
    const courses = await listOpenCourses(studentId);
    return res.json({
      success: true,
      data: courses.map((c) => ({
        course_id: c.courseId,
        course_name: c.courseName,
        description: c.description,
        price: c.price,
        duration_weeks: c.durationWeeks,
        status: c.status,
      })),
    });
  } catch (err) {
    console.error("listStudentCourses error:", err);
    return res.status(500).json({ success: false, data: null, message: "Failed to fetch your courses" });
  }
}

module.exports = { listCourses, listCourseModules, listStudentCourses };

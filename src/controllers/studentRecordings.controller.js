const prisma = require("../config/db");
const { verifyToken } = require("../middleware/auth.middleware");

function resolveStudentIdFromReq(req) {
  if (req.query?.student_id && !isNaN(Number(req.query.student_id))) {
    return Number(req.query.student_id);
  }
  const authHeader = req.headers?.authorization || req.headers?.Authorization;
  if (authHeader && typeof authHeader === "string") {
    const parts = authHeader.split(" ");
    if (parts.length === 2 && parts[0].toLowerCase() === "bearer") {
      const decoded = verifyToken(parts[1]);
      if (decoded?.studentId) {
        return Number(decoded.studentId);
      }
    }
  }
  return null;
}

/**
 * GET /api/students/recordings
 * Fetch lecture recordings for student dashboard ("Learn")
 */
async function getStudentRecordings(req, res) {
  try {
    const moduleIdInput = req.query.module_id;
    const search = req.query.search;

    // Resolve valid studentId
    let studentId = resolveStudentIdFromReq(req) || 1;
    let student = await prisma.student.findUnique({
      where: { studentId },
      include: { user: true },
    });

    if (!student) {
      student = await prisma.student.findFirst({ include: { user: true } });
      if (student) studentId = student.studentId;
    }

    // Build filter
    const where = {
      materialType: "VIDEO",
      status: "ACTIVE",
      visibility: "VISIBLE",
    };

    if (moduleIdInput && !isNaN(Number(moduleIdInput))) {
      where.moduleId = Number(moduleIdInput);
    }

    if (search && search.trim() !== "") {
      where.title = {
        contains: search.trim(),
        mode: "insensitive",
      };
    }

    const materials = await prisma.lectureMaterial.findMany({
      where,
      orderBy: { uploadedAt: "desc" },
      include: {
        module: {
          include: {
            course: true,
          },
        },
        materialProgress: {
          where: studentId ? { studentId } : undefined,
        },
      },
    });

    const formattedRecordings = materials.map((m, index) => {
      const prog = m.materialProgress && m.materialProgress.length > 0 ? m.materialProgress[0] : null;
      const durationSecs = m.durationSecs || 2700;
      const watchedSecs = prog ? prog.watchedSecs || 0 : 0;
      const isCompleted = prog ? prog.isCompleted : false;

      let watchedPct = 0;
      if (isCompleted) {
        watchedPct = 100;
      } else if (durationSecs > 0 && watchedSecs > 0) {
        watchedPct = Math.min(99, Math.round((watchedSecs / durationSecs) * 100));
      }

      const durationMins = Math.round(durationSecs / 60);
      const durationLabel = `${durationMins}:00`;

      // Mock lock status for 3rd card demonstration if requested or uncompleted prerequisite
      const isLocked = index > 4;

      return {
        material_id: m.materialId,
        title: m.title,
        description: m.description,
        file_url: m.fileUrl,
        thumbnail_url: m.thumbnailUrl,
        duration_secs: durationSecs,
        duration_label: durationLabel,
        module_id: m.moduleId,
        module_name: m.module ? m.module.moduleName : "Module 04",
        course_name: m.module?.course ? m.module.course.courseName : "Cardiovascular Medicine",
        category: m.module ? m.module.moduleName.split(":")[1]?.trim() || "Cardiovascular" : "Cardiovascular",
        watched_pct: watchedPct,
        watched_secs: watchedSecs,
        is_completed: isCompleted,
        is_locked: isLocked,
      };
    });

    return res.json({
      success: true,
      data: {
        student_name: student?.user?.fullName || "Nethmi Perera",
        student_code: student?.studentCode || "2026-MED-042",
        student_id: student?.studentCode || (student?.studentId ? `STU-${student.studentId}` : "2026-MED-042"),
        phone_number: student?.user?.phone || student?.guardianPhone || "+44 7700 900077",
        recordings: formattedRecordings,
      },
    });
  } catch (error) {
    console.error("getStudentRecordings error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch student recordings" });
  }
}

/**
 * GET /api/students/recordings/:id
 * Get single recording details for high restricted secure player
 */
async function getStudentRecordingById(req, res) {
  try {
    const materialId = Number(req.params.id);

    if (isNaN(materialId)) {
      return res.status(400).json({ success: false, message: "Invalid recording ID" });
    }

    let studentId = resolveStudentIdFromReq(req) || 1;
    let student = await prisma.student.findUnique({
      where: { studentId },
      include: { user: true },
    });

    if (!student) {
      student = await prisma.student.findFirst({ include: { user: true } });
      if (student) studentId = student.studentId;
    }

    const material = await prisma.lectureMaterial.findUnique({
      where: { materialId },
      include: {
        module: {
          include: {
            course: true,
          },
        },
        materialProgress: {
          where: studentId ? { studentId } : undefined,
        },
      },
    });

    if (!material) {
      return res.status(404).json({ success: false, message: "Recording not found" });
    }

    // Fetch sibling module recordings for right sidebar list
    const moduleRecordings = await prisma.lectureMaterial.findMany({
      where: {
        moduleId: material.moduleId,
        materialType: "VIDEO",
        status: "ACTIVE",
        visibility: "VISIBLE",
      },
      orderBy: { uploadedAt: "asc" },
      include: {
        materialProgress: {
          where: studentId ? { studentId } : undefined,
        },
      },
    });

    const prog = material.materialProgress && material.materialProgress.length > 0 ? material.materialProgress[0] : null;

    const formattedModuleRecordings = moduleRecordings.map((m) => {
      const mProg = m.materialProgress && m.materialProgress.length > 0 ? m.materialProgress[0] : null;
      const durationMins = m.durationSecs ? Math.round(m.durationSecs / 60) : 35;
      return {
        material_id: m.materialId,
        title: m.title,
        thumbnail_url: m.thumbnailUrl,
        duration_label: `${durationMins}:00`,
        is_completed: mProg ? mProg.isCompleted : false,
        is_active: m.materialId === materialId,
      };
    });

    const completedCount = formattedModuleRecordings.filter((m) => m.is_completed).length;

    return res.json({
      success: true,
      data: {
        recording: {
          material_id: material.materialId,
          title: material.title,
          description: material.description,
          file_url: material.fileUrl || "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4",
          thumbnail_url: material.thumbnailUrl,
          duration_secs: material.durationSecs || 2700,
          module_id: material.moduleId,
          module_name: material.module ? material.module.moduleName : "Module 04: Cardiovascular Medicine",
          course_name: material.module?.course ? material.module.course.courseName : "Cardiovascular Medicine",
          watched_secs: prog ? prog.watchedSecs || 0 : 0,
          is_completed: prog ? prog.isCompleted : false,
        },
        watermark: {
          student_name: student?.user?.fullName || "Nethmi Perera",
          student_code: student?.studentCode || "2026-MED-042",
          student_id: student?.studentCode || (student?.studentId ? `STU-${student.studentId}` : "2026-MED-042"),
          phone_number: student?.user?.phone || student?.guardianPhone || "+44 7700 900077",
        },
        module_sidebar: {
          recordings: formattedModuleRecordings,
          total_count: formattedModuleRecordings.length,
          completed_count: completedCount,
          progress_pct: formattedModuleRecordings.length > 0 ? Math.round((completedCount / formattedModuleRecordings.length) * 100) : 0,
        },
      },
    });
  } catch (error) {
    console.error("getStudentRecordingById error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch student recording player data" });
  }
}

/**
 * POST /api/students/recordings/:id/progress
 * Update student watch progress
 */
async function saveStudentRecordingProgress(req, res) {
  try {
    const materialId = Number(req.params.id);
    const { student_id = 1, watched_secs = 0, is_completed = false } = req.body;

    if (isNaN(materialId)) {
      return res.status(400).json({ success: false, message: "Invalid recording ID" });
    }

    let studentId = Number(student_id) || 1;
    let student = await prisma.student.findUnique({ where: { studentId } });
    if (!student) {
      student = await prisma.student.findFirst();
      if (student) studentId = student.studentId;
    }

    if (!studentId) {
      return res.status(400).json({ success: false, message: "No valid student found" });
    }

    const progressRecord = await prisma.materialProgress.upsert({
      where: {
        studentId_materialId: {
          studentId: studentId,
          materialId: materialId,
        },
      },
      update: {
        watchedSecs: Math.round(Number(watched_secs)),
        isCompleted: Boolean(is_completed),
      },
      create: {
        studentId: studentId,
        materialId: materialId,
        watchedSecs: Math.round(Number(watched_secs)),
        isCompleted: Boolean(is_completed),
      },
    });

    return res.json({
      success: true,
      message: "Progress updated successfully",
      data: progressRecord,
    });
  } catch (error) {
    console.error("saveStudentRecordingProgress error:", error);
    return res.status(500).json({ success: false, message: "Failed to save watch progress" });
  }
}

module.exports = {
  getStudentRecordings,
  getStudentRecordingById,
  saveStudentRecordingProgress,
};

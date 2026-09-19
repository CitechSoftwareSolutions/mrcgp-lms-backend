const prisma = require("../config/db");

/** Enrollments that give a student access to a course's content */
const LEARNING_ENROLLMENT_STATUSES = ["ACTIVE", "COMPLETED"];

/** 3725 -> "1:02:05", 95 -> "1:35", unknown -> "" */
function formatDuration(totalSecs) {
  const secs = Math.round(Number(totalSecs));
  if (!Number.isFinite(secs) || secs <= 0) return "";
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/**
 * The batches this student may learn from. `open` is the subset whose LMS
 * access is currently OPEN; a batch that is CLOSED is still listed (so the
 * student can see the content exists) but its recordings are locked.
 */
async function loadLearningBatches(studentId) {
  const enrollments = await prisma.enrollment.findMany({
    where: { studentId, status: { in: LEARNING_ENROLLMENT_STATUSES } },
    select: { batchId: true, accessStatus: true },
  });
  return {
    all: enrollments.map((e) => e.batchId),
    open: new Set(enrollments.filter((e) => e.accessStatus === "OPEN").map((e) => e.batchId)),
  };
}

async function loadStudent(studentId) {
  return prisma.student.findUnique({
    where: { studentId },
    include: { user: true },
  });
}

function watermarkFor(student) {
  return {
    student_name: student?.user?.fullName || "",
    student_code: student?.studentCode || "",
    student_id: student?.studentCode || (student?.studentId ? `STU-${student.studentId}` : ""),
    phone_number: student?.user?.phone || student?.guardianPhone || "",
  };
}

function missingStudent(res) {
  return res.status(400).json({ success: false, message: "A student account is required" });
}

/**
 * GET /api/student-portal/recordings
 * The lecture recordings of the courses the signed-in student is enrolled in
 */
async function getStudentRecordings(req, res) {
  try {
    const studentId = req.studentId;
    if (!studentId) return missingStudent(res);

    const student = await loadStudent(studentId);
    if (!student) {
      return res.status(404).json({ success: false, message: "Student profile not found" });
    }

    const batches = await loadLearningBatches(studentId);

    const where = {
      materialType: "VIDEO",
      status: "ACTIVE",
      visibility: "VISIBLE",
      batchId: { in: batches.all },
    };

    const moduleIdInput = req.query.module_id;
    if (moduleIdInput && !isNaN(Number(moduleIdInput))) {
      where.moduleId = Number(moduleIdInput);
    }

    const search = req.query.search;
    if (search && String(search).trim() !== "") {
      where.title = { contains: String(search).trim(), mode: "insensitive" };
    }

    const materials =
      batches.all.length === 0
        ? []
        : await prisma.lectureMaterial.findMany({
            where,
            orderBy: { uploadedAt: "desc" },
            include: {
              module: { include: { course: true } },
              materialProgress: { where: { studentId } },
            },
          });

    const recordings = materials.map((m) => {
      const prog = m.materialProgress && m.materialProgress.length > 0 ? m.materialProgress[0] : null;
      const durationSecs = m.durationSecs || 0;
      const watchedSecs = prog ? prog.watchedSecs || 0 : 0;
      const isCompleted = prog ? prog.isCompleted : false;

      let watchedPct = 0;
      if (isCompleted) {
        watchedPct = 100;
      } else if (durationSecs > 0 && watchedSecs > 0) {
        watchedPct = Math.min(99, Math.round((watchedSecs / durationSecs) * 100));
      }

      const isLocked = !batches.open.has(m.batchId);

      return {
        material_id: m.materialId,
        title: m.title,
        description: m.description,
        file_url: isLocked ? null : m.fileUrl,
        thumbnail_url: m.thumbnailUrl,
        duration_secs: durationSecs,
        duration_label: formatDuration(durationSecs),
        module_id: m.moduleId,
        module_name: m.module ? m.module.moduleName : "General",
        course_name: m.module?.course ? m.module.course.courseName : "",
        category: m.module ? m.module.moduleName.split(":")[1]?.trim() || "" : "",
        watched_pct: watchedPct,
        watched_secs: watchedSecs,
        is_completed: isCompleted,
        is_locked: isLocked,
        lock_reason: isLocked ? "ACCESS_CLOSED" : null,
      };
    });

    return res.json({
      success: true,
      data: {
        ...watermarkFor(student),
        recordings,
      },
    });
  } catch (error) {
    console.error("getStudentRecordings error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch student recordings" });
  }
}

/**
 * GET /api/student-portal/recordings/:id
 * One recording for the secure player (only if the student is enrolled and has access)
 */
async function getStudentRecordingById(req, res) {
  try {
    const materialId = Number(req.params.id);
    if (!Number.isInteger(materialId) || materialId < 1) {
      return res.status(400).json({ success: false, message: "Invalid recording ID" });
    }

    const studentId = req.studentId;
    if (!studentId) return missingStudent(res);

    const student = await loadStudent(studentId);
    if (!student) {
      return res.status(404).json({ success: false, message: "Student profile not found" });
    }

    const material = await prisma.lectureMaterial.findUnique({
      where: { materialId },
      include: {
        module: { include: { course: true } },
        materialProgress: { where: { studentId } },
      },
    });

    // A recording of a course the student is not in is reported as missing, not forbidden
    const batches = await loadLearningBatches(studentId);
    if (!material || material.status !== "ACTIVE" || material.visibility !== "VISIBLE" || !batches.all.includes(material.batchId)) {
      return res.status(404).json({ success: false, message: "Recording not found" });
    }
    if (!batches.open.has(material.batchId)) {
      return res.status(403).json({
        success: false,
        message: "Your access to this course is currently closed. Please contact the administration.",
      });
    }

    // Sibling recordings of the same module in the same batch, for the side list
    const moduleRecordings = await prisma.lectureMaterial.findMany({
      where: {
        moduleId: material.moduleId,
        batchId: material.batchId,
        materialType: "VIDEO",
        status: "ACTIVE",
        visibility: "VISIBLE",
      },
      orderBy: { uploadedAt: "asc" },
      include: { materialProgress: { where: { studentId } } },
    });

    const prog = material.materialProgress && material.materialProgress.length > 0 ? material.materialProgress[0] : null;

    const formattedModuleRecordings = moduleRecordings.map((m) => {
      const mProg = m.materialProgress && m.materialProgress.length > 0 ? m.materialProgress[0] : null;
      return {
        material_id: m.materialId,
        title: m.title,
        thumbnail_url: m.thumbnailUrl,
        duration_label: formatDuration(m.durationSecs),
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
          duration_secs: material.durationSecs || 0,
          module_id: material.moduleId,
          module_name: material.module ? material.module.moduleName : "General",
          course_name: material.module?.course ? material.module.course.courseName : "",
          watched_secs: prog ? prog.watchedSecs || 0 : 0,
          is_completed: prog ? prog.isCompleted : false,
        },
        watermark: watermarkFor(student),
        module_sidebar: {
          recordings: formattedModuleRecordings,
          total_count: formattedModuleRecordings.length,
          completed_count: completedCount,
          progress_pct:
            formattedModuleRecordings.length > 0
              ? Math.round((completedCount / formattedModuleRecordings.length) * 100)
              : 0,
        },
      },
    });
  } catch (error) {
    console.error("getStudentRecordingById error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch student recording player data" });
  }
}

/**
 * POST /api/student-portal/recordings/:id/progress
 * Save the signed-in student's watch progress
 */
async function saveStudentRecordingProgress(req, res) {
  try {
    const materialId = Number(req.params.id);
    if (!Number.isInteger(materialId) || materialId < 1) {
      return res.status(400).json({ success: false, message: "Invalid recording ID" });
    }

    const studentId = req.studentId;
    if (!studentId) return missingStudent(res);

    const material = await prisma.lectureMaterial.findUnique({
      where: { materialId },
      select: { batchId: true, status: true },
    });
    const batches = await loadLearningBatches(studentId);
    if (!material || material.status !== "ACTIVE" || !batches.open.has(material.batchId)) {
      return res.status(404).json({ success: false, message: "Recording not found" });
    }

    const watchedSecs = Math.max(0, Math.round(Number(req.body.watched_secs) || 0));
    const reachedEnd = Boolean(req.body.is_completed);

    const existing = await prisma.materialProgress.findUnique({
      where: { studentId_materialId: { studentId, materialId } },
      select: { isCompleted: true },
    });

    // Finishing a lesson is permanent: watching it again must not un-complete it
    const isCompleted = reachedEnd || Boolean(existing?.isCompleted);

    const progressRecord = await prisma.materialProgress.upsert({
      where: { studentId_materialId: { studentId, materialId } },
      update: { watchedSecs, isCompleted },
      create: { studentId, materialId, watchedSecs, isCompleted },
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
  formatDuration,
};

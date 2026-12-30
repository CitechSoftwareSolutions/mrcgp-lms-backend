const prisma = require("../config/db");
const paymentAccessService = require("../services/paymentAccess.service");
const videos = require("../services/recordingVideo.service");

/**
 * The student a request is for: always the signed-in student. An administrator may look through one
 * particular student's eyes with ?student_id=. A request is never defaulted to some other student.
 */
async function resolveStudentFromReq(req) {
  const user = req.user;
  if (!user) return null;

  let where = null;
  if (user.role === "STUDENT") {
    where = user.studentId ? { studentId: Number(user.studentId) } : { userId: Number(user.userId) };
  } else if (user.role === "ADMIN" && Number.isInteger(Number(req.query?.student_id)) && Number(req.query.student_id) > 0) {
    where = { studentId: Number(req.query.student_id) };
  }
  if (!where) return null;

  return await prisma.student.findUnique({ where, include: { user: true } });
}

const NOT_A_STUDENT_MESSAGE = "A student account is required to view recordings";

/** The enrollments this student can currently open: not suspended, and with access switched on */
async function accessibleEnrollments(studentId) {
  return await prisma.enrollment.findMany({
    where: { studentId, accessStatus: "OPEN", status: { in: ["ACTIVE", "COMPLETED"] } },
    select: { batchId: true, batch: { select: { courseId: true } } },
  });
}

/** The batches this student can currently open */
async function accessibleBatchIds(studentId) {
  return (await accessibleEnrollments(studentId)).map((e) => e.batchId);
}

/**
 * The student's courses with their active modules, in module order, and how
 * many recordings each module holds for this student. Empty modules are kept
 * so the page can say "No recordings yet".
 */
async function studentCourseModules(courseIds, visibleWhere) {
  if (courseIds.length === 0) return [];
  const [courses, counts] = await Promise.all([
    prisma.course.findMany({
      where: { courseId: { in: courseIds } },
      select: {
        courseId: true,
        courseName: true,
        coverImageKey: true,
        modules: {
          // Only modules that hold recordings
          where: { contentType: { in: ["RECORDINGS", "BOTH"] }, ...{ status: "ACTIVE", OR: [{ parentModuleId: null }, { parent: { status: "ACTIVE" } }] } },
          select: { moduleId: true, parentModuleId: true, moduleName: true, moduleOrder: true },
          orderBy: [{ moduleOrder: "asc" }, { moduleId: "asc" }],
        },
      },
      orderBy: { courseName: "asc" },
    }),
    prisma.lectureMaterial.groupBy({ by: ["moduleId"], where: visibleWhere, _count: { _all: true } }),
  ]);
  const byModule = new Map(counts.map((row) => [row.moduleId, row._count._all]));
  return courses.map((course) => {
    const modules = course.modules.map((m) => ({
      module_id: m.moduleId,
      parent_module_id: m.parentModuleId ?? null,
      module_name: m.moduleName,
      recording_count: byModule.get(m.moduleId) || 0,
    }));
    return {
      course_id: course.courseId,
      course_name: course.courseName,
      cover_image_key: course.coverImageKey,
      recording_count: modules.reduce((sum, m) => sum + m.recording_count, 0),
      modules,
    };
  });
}

/** A recording is for students only while it is active, visible, in one of their batches and before its access deadline */
function studentVisibleWhere(batchIds, now) {
  return {
    materialType: "VIDEO",
    status: "ACTIVE",
    visibility: "VISIBLE",
    batchId: { in: batchIds },
    // A module the admin switched off takes its recordings with it, and a
    // main module switched off takes its sub-modules' recordings too
    module: { status: "ACTIVE", OR: [{ parentModuleId: null }, { parent: { status: "ACTIVE" } }] },
    OR: [{ deadlineAt: null }, { deadlineAt: { gt: now } }],
  };
}

function formatDuration(seconds) {
  if (!seconds || seconds <= 0) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

/**
 * GET /api/students/recordings or /api/student-portal/recordings
 * Fetch lecture recordings for student dashboard ("Learn")
 */
async function getStudentRecordings(req, res) {
  try {
    const moduleIdInput = req.query.module_id;
    const search = req.query.search;

    const student = await resolveStudentFromReq(req);
    if (!student) {
      return res.status(403).json({ success: false, message: NOT_A_STUDENT_MESSAGE });
    }
    const studentId = student.studentId;

    // Only the recordings of the student's own batches
    const enrollments = await accessibleEnrollments(studentId);
    const visibleWhere = studentVisibleWhere(
      enrollments.map((e) => e.batchId),
      new Date()
    );
    const where = { ...visibleWhere };
    const courseIds = [...new Set(enrollments.map((e) => e.batch?.courseId).filter(Boolean))];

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
      // Lecture order: the first one given comes first
      orderBy: { uploadedAt: "asc" },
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

    const accessEval = studentId ? await paymentAccessService.evaluateStudentAccess(studentId) : null;

    const formattedRecordings = materials.map((m) => {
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

      const durationLabel = formatDuration(durationSecs);
      const access = paymentAccessService.checkMaterialAccess(m, accessEval);
      const isLocked = !access.isAccessible;

      return {
        material_id: m.materialId,
        title: m.title,
        description: m.description,
        thumbnail_url: m.thumbnailUrl,
        duration_secs: durationSecs,
        duration_label: durationLabel,
        module_id: m.moduleId,
        module_name: m.module?.moduleName || "",
        course_id: m.module?.courseId ?? null,
        course_name: m.module?.course?.courseName || "",
        category: m.module?.moduleName
          ? m.module.moduleName.includes(":")
            ? m.module.moduleName.split(":")[1].trim()
            : m.module.moduleName
          : "General",
        watched_pct: watchedPct,
        watched_secs: watchedSecs,
        is_completed: isCompleted,
        is_locked: isLocked,
        lock_reason: access.lockReason || null,
      };
    });

    return res.json({
      success: true,
      data: {
        student_name: student?.user?.fullName || "",
        student_code: student?.studentCode || (student?.studentId ? `STU-${student.studentId}` : ""),
        student_id: student?.studentCode || (student?.studentId ? `STU-${student.studentId}` : ""),
        phone_number: student?.user?.phone || student?.guardianPhone || "",
        has_overdue_payment: accessEval?.hasOverduePayment || false,
        overdue_installments: accessEval?.overdueInstallments || [],
        recordings: formattedRecordings,
        // The student's courses and modules, for course → module → recordings
        courses: await studentCourseModules(courseIds, visibleWhere),
      },
    });
  } catch (error) {
    console.error("getStudentRecordings error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch student recordings" });
  }
}

/**
 * The recording a request names, once it is certain this student may watch it now: their own open batch,
 * visible, before its deadline, and not locked by an overdue installment. Otherwise it answers the request
 * itself and returns null.
 */
async function openRecording(req, res) {
  const materialId = Number(req.params.id);
  if (isNaN(materialId)) {
    res.status(400).json({ success: false, message: "Invalid recording ID" });
    return null;
  }
  const student = await resolveStudentFromReq(req);
  if (!student) {
    res.status(403).json({ success: false, message: NOT_A_STUDENT_MESSAGE });
    return null;
  }
  const { studentId } = student;
  const visibleToStudent = studentVisibleWhere(await accessibleBatchIds(studentId), new Date());
  const material = await prisma.lectureMaterial.findFirst({
    where: { materialId, ...visibleToStudent },
    omit: { zoomUrl: false, youtubeVideoId: false },
    include: { module: { include: { course: true } }, materialProgress: { where: { studentId } } },
  });
  if (!material) {
    res.status(404).json({ success: false, message: "Recording not found" });
    return null;
  }
  const accessEval = await paymentAccessService.evaluateStudentAccess(studentId);
  if (!paymentAccessService.checkMaterialAccess(material, accessEval).isAccessible) {
    res.status(403).json({
      success: false,
      message: "This lecture recording is locked because an installment payment is pending. Please settle your installment to unlock.",
      is_payment_locked: true,
      lock_reason: "PAYMENT_OVERDUE",
      overdue_installments: accessEval?.overdueInstallments || [],
    });
    return null;
  }
  return { material, materialId, student, studentId, visibleToStudent, accessEval };
}

/**
 * GET /api/students/recordings/:id/link?download=1
 * A short-lived link to an uploaded video. The player asks again when it runs out, and every time the
 * student's access is checked again. With download=1, a link to save it, only where downloading is allowed.
 */
async function getStudentRecordingLink(req, res) {
  try {
    const opened = await openRecording(req, res);
    if (!opened) return undefined;
    const { material } = opened;
    const source = videos.sourceOf(material);
    const download = req.query.download === "1";
    if (download && !videos.canDownload(material)) {
      return res.status(403).json({ success: false, message: "This recording cannot be downloaded" });
    }
    if (!download && source !== "FILE") {
      return res.status(404).json({ success: false, message: "This recording has no video file" });
    }
    const url = source === "ZOOM" ? material.zoomUrl : await videos.signedFileUrl(material, { download });
    if (!url) return res.status(404).json({ success: false, message: "The video file is missing" });
    res.set("Cache-Control", "no-store");
    return res.json({ success: true, data: { url, expires_in: videos.PLAYBACK_TTL_SECS } });
  } catch (error) {
    console.error("getStudentRecordingLink error:", error);
    return res.status(500).json({ success: false, message: "Failed to open the video" });
  }
}

/**
 * GET /api/students/recordings/:id or /api/student-portal/recordings/:id
 * Get single recording details for high restricted secure player
 */
async function getStudentRecordingById(req, res) {
  try {
    const opened = await openRecording(req, res);
    if (!opened) return undefined;
    const { material, materialId, student, studentId, visibleToStudent, accessEval } = opened;

    // Fetch sibling module recordings for right sidebar list
    const moduleRecordings = await prisma.lectureMaterial.findMany({
      where: { moduleId: material.moduleId, ...visibleToStudent },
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
      const durationLabel = formatDuration(m.durationSecs || 0);
      const mAccess = paymentAccessService.checkMaterialAccess(m, accessEval);
      const isLocked = !mAccess.isAccessible;

      return {
        material_id: m.materialId,
        title: m.title,
        thumbnail_url: m.thumbnailUrl,
        duration_label: durationLabel,
        is_completed: mProg ? mProg.isCompleted : false,
        is_active: m.materialId === materialId,
        is_locked: isLocked,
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
          // An uploaded video or a Zoom page is opened through /recordings/:id/link
          source: videos.sourceOf(material),
          can_download: videos.canDownload(material),
          vimeo_video_id: material.vimeoVideoId || null,
          youtube_video_id: material.youtubeVideoId || null,
          thumbnail_url: material.thumbnailUrl,
          duration_secs: material.durationSecs || 0,
          module_id: material.moduleId,
          // A sub-module's recordings are listed inside its main module
          parent_module_id: material.module?.parentModuleId ?? null,
          course_id: material.module?.courseId ?? null,
          module_name: material.module?.moduleName || "",
          course_name: material.module?.course?.courseName || "",
          watched_secs: prog ? prog.watchedSecs || 0 : 0,
          is_completed: prog ? prog.isCompleted : false,
        },
        watermark: {
          student_name: student?.user?.fullName || "",
          student_code: student?.studentCode || (student?.studentId ? `STU-${student.studentId}` : ""),
          student_id: student?.studentCode || (student?.studentId ? `STU-${student.studentId}` : ""),
          phone_number: student?.user?.phone || student?.guardianPhone || "",
        },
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
 * POST /api/students/recordings/:id/progress or /api/student-portal/recordings/:id/progress
 * Update student watch progress
 */
async function saveStudentRecordingProgress(req, res) {
  try {
    const materialId = Number(req.params.id);
    const { watched_secs = 0, is_completed = false } = req.body;

    if (isNaN(materialId)) {
      return res.status(400).json({ success: false, message: "Invalid recording ID" });
    }

    const student = await resolveStudentFromReq(req);
    if (!student) {
      return res.status(403).json({ success: false, message: NOT_A_STUDENT_MESSAGE });
    }
    const targetStudentId = student.studentId;

    // Progress can only be saved for a recording the student can actually open
    const recording = await prisma.lectureMaterial.findFirst({
      where: { materialId, ...studentVisibleWhere(await accessibleBatchIds(targetStudentId), new Date()) },
      select: { materialId: true },
    });
    if (!recording) {
      return res.status(404).json({ success: false, message: "Recording not found" });
    }

    const progressRecord = await prisma.materialProgress.upsert({
      where: {
        studentId_materialId: {
          studentId: targetStudentId,
          materialId: materialId,
        },
      },
      update: {
        watchedSecs: Math.round(Number(watched_secs)),
        isCompleted: Boolean(is_completed),
      },
      create: {
        studentId: targetStudentId,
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
  getStudentRecordingLink,
  saveStudentRecordingProgress,
};

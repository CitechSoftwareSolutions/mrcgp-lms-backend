const prisma = require("../config/db");
const studentMaterialRepository = require("../repositories/studentMaterial.repository");
const storageService = require("./storage.service");
const paymentAccessService = require("./paymentAccess.service");
const { sanitizeNote } = require("../utils/noteHtml");

/**
 * Course materials as a student sees them (LMS-MAT-06).
 *
 * Read-only. A student reaches a material through an enrollment in its batch;
 * nothing here accepts student input beyond recording that a material was
 * opened. Raw storage URLs are never returned: managed files are fetched
 * through the authorized download route so a copied link cannot bypass the
 * enrollment, deadline and payment checks.
 */

const ALLOWED_CATEGORIES = [
  "SHORT_NOTE",
  "NICE_SUMMARY",
  "LECTURE_MATERIAL",
  "GUIDELINE",
  "OTHER",
];

/** Formats the LMS viewer can show on screen. Word documents cannot be. */
const VIEWABLE_TYPES = ["PDF", "IMAGE"];

function httpError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function isBlank(value) {
  return value === undefined || value === null || value === "";
}

function toPositiveInt(value, label) {
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0) {
    throw httpError(`Invalid ${label}. Must be a positive integer`);
  }
  return num;
}

/**
 * The student a request is for: always the signed-in student. An administrator
 * may look through one student's eyes with ?student_id=, matching the behaviour
 * of the recordings endpoints. A request is never defaulted to another student.
 *
 * @param {object} req
 * @returns {Promise<object|null>}
 */
async function resolveStudentFromReq(req) {
  const user = req.user;
  if (!user) return null;

  let where = null;
  if (user.role === "STUDENT") {
    where = user.studentId
      ? { studentId: Number(user.studentId) }
      : { userId: Number(user.userId) };
  } else if (
    user.role === "ADMIN" &&
    Number.isInteger(Number(req.query?.student_id)) &&
    Number(req.query.student_id) > 0
  ) {
    where = { studentId: Number(req.query.student_id) };
  }
  if (!where) return null;

  return await prisma.student.findUnique({ where });
}

/**
 * Shape one material for the student view.
 *
 * fileUrl is emitted only for LINK, whose target is an external address the
 * student may follow directly. Managed objects expose a downloadPath instead,
 * and only when downloading is permitted.
 *
 * A payment-locked material still appears, so the student can see what is
 * waiting and why, but it carries no content of any kind: no download path, no
 * external address, no note body. Withholding only the download would leave
 * LINK and TEXT materials readable, which is the whole material for those two
 * formats. Every content field is gated on one flag below rather than each
 * deciding for itself, so a field added later cannot quietly escape the lock.
 *
 * @param {object} material
 * @param {object|null} progress
 * @param {boolean} isPaymentLocked
 * @returns {object}
 */
function formatMaterial(material, progress, isPaymentLocked) {
  const canDownload = material.allowDownload !== false && !isPaymentLocked;
  // The single gate: nothing a student could read, open or fetch passes this
  // when a payment is outstanding.
  const canReachContent = !isPaymentLocked;
  // PDFs and images can be read on screen in the LMS viewer whether or not
  // downloading is allowed; that setting only controls saving a copy.
  const canView = canReachContent && VIEWABLE_TYPES.includes(material.materialType);

  return {
    materialId: material.materialId,
    title: material.title,
    description: material.description,
    category: material.category,
    materialType: material.materialType,
    // null when the material was never filed against a week; the UI groups
    // those separately rather than guessing a week for them.
    weekNumber: material.weekNumber ?? null,
    fileName: material.fileName,
    fileSizeBytes: material.fileSizeBytes,
    mimeType: material.mimeType,
    pageCount: material.pageCount,
    uploadedAt: material.uploadedAt,
    deadlineAt: material.deadlineAt,
    allowDownload: canDownload,
    // Whether the LMS viewer draws the student's name and email over it
    showWatermark: material.showWatermark !== false,
    // TEXT materials carry their body inline so the student can read them
    // without a download. The body IS the material, so it is withheld while
    // the account is locked.
    // Cleaned again on the way out, so nothing unsafe reaches a browser even
    // if it was stored before notes were cleaned on save.
    textContent:
      material.materialType === "TEXT" && canReachContent ? sanitizeNote(material.textContent) : null,
    // External links are safe to hand over once paid; managed objects never are.
    externalUrl: material.materialType === "LINK" && canReachContent ? material.fileUrl : null,
    downloadPath:
      material.materialType === "LINK" || !canDownload
        ? null
        : `/api/students/materials/${material.materialId}/download`,
    viewPath: canView ? `/api/students/materials/${material.materialId}/view` : null,
    isPaymentLocked,
    module: material.module
      ? {
          moduleId: material.module.moduleId,
          moduleName: material.module.moduleName,
          moduleOrder: material.module.moduleOrder,
        }
      : null,
    course: material.batch?.course || material.module?.course
      ? {
          courseId: (material.batch?.course || material.module?.course).courseId,
          courseName: (material.batch?.course || material.module?.course).courseName,
        }
      : null,
    batch: material.batch
      ? { batchId: material.batch.batchId, batchName: material.batch.batchName }
      : null,
    isCompleted: progress ? Boolean(progress.isCompleted) : false,
    lastPage: progress ? progress.lastPage : null,
  };
}

/**
 * The materials a student may open, paginated and filterable.
 *
 * @param {object} req
 * @returns {Promise<object>}
 */
async function listMaterials(req) {
  const student = await resolveStudentFromReq(req);
  if (!student) {
    throw httpError("A student account is required to view materials", 403);
  }
  const studentId = student.studentId;

  const { page, limit, search, courseId, moduleId, batchId, category, materialType } =
    req.query || {};

  let normalizedPage = 1;
  if (!isBlank(page)) {
    const num = Number(page);
    if (Number.isInteger(num) && num > 0) normalizedPage = num;
  }

  let normalizedLimit = 20;
  if (!isBlank(limit)) {
    const num = Number(limit);
    if (Number.isInteger(num) && num > 0 && num <= 100) normalizedLimit = num;
  }

  const enrollments = await studentMaterialRepository.accessibleEnrollments(studentId);
  const batchIds = enrollments.map((e) => e.batchId);
  if (batchIds.length === 0) {
    return {
      materials: [],
      courses: [],
      categories: [],
      pagination: { page: normalizedPage, limit: normalizedLimit, total: 0, totalPages: 0 },
    };
  }

  const where = studentMaterialRepository.studentVisibleWhere(enrollments, new Date());

  if (!isBlank(courseId)) {
    where.module = { courseId: toPositiveInt(courseId, "courseId") };
  }
  if (!isBlank(batchId)) {
    const requested = toPositiveInt(batchId, "batchId");
    // Narrow within the student's own batches: an unrelated id yields nothing
    // rather than widening access. Course-wide materials (batchId = null) for
    // that batch's course remain visible alongside the batch's own materials.
    const enrollment = enrollments.find((e) => e.batchId === requested);
    if (!enrollment) {
      where.AND.push({ batchId: { in: [] } });
    } else if (enrollment.courseId) {
      where.AND.push({
        OR: [
          { batchId: requested },
          { batchId: null, module: { courseId: enrollment.courseId } },
        ],
      });
    } else {
      where.AND.push({ batchId: requested });
    }
  }
  if (!isBlank(moduleId)) {
    // A main module brings its sub-modules' materials along
    const id = toPositiveInt(moduleId, "moduleId");
    where.AND.push({ OR: [{ moduleId: id }, { module: { parentModuleId: id } }] });
  }
  // The categories the open course or module actually holds, whatever the
  // search or selected category, so the UI offers only those (and none when
  // there is just one).
  const categoryScopeWhere = { ...where, AND: [...where.AND] };

  if (!isBlank(search) && typeof search === "string" && search.trim() !== "") {
    where.title = { contains: search.trim(), mode: "insensitive" };
  }
  if (!isBlank(category)) {
    const upper = String(category).toUpperCase();
    if (!ALLOWED_CATEGORIES.includes(upper)) {
      throw httpError(`Invalid category. Allowed values are: ${ALLOWED_CATEGORIES.join(", ")}`);
    }
    where.category = upper;
  }
  if (!isBlank(materialType)) {
    const upper = String(materialType).toUpperCase();
    if (!studentMaterialRepository.STUDENT_MATERIAL_TYPES.includes(upper)) {
      throw httpError(
        `Invalid materialType. Allowed values are: ${studentMaterialRepository.STUDENT_MATERIAL_TYPES.join(", ")}`
      );
    }
    where.materialType = upper;
  }

  const { total, materials } = await studentMaterialRepository.getStudentMaterials({
    where,
    skip: (normalizedPage - 1) * normalizedLimit,
    take: normalizedLimit,
    // Oldest first: a student reads a module forwards, not newest-upload first.
    orderBy: [{ uploadedAt: "asc" }, { materialId: "asc" }],
  });

  const progressMap = await studentMaterialRepository.getProgressMap(
    studentId,
    materials.map((m) => m.materialId)
  );

  const accessEval = await paymentAccessService.evaluateStudentAccess(studentId);

  const formatted = materials.map((material) => {
    const access = paymentAccessService.checkMaterialAccess(material, accessEval);
    return formatMaterial(material, progressMap.get(material.materialId), !access.isAccessible);
  });

  // The student's own courses, so the UI can open on a course picker and offer
  // a course filter without a second request.
  const batches = await studentMaterialRepository.getEnrolledCourses(studentId);

  // Counts for the course picker are deliberately taken across every batch and
  // course-wide material the student can reach, not through the current course
  // filter: the picker has to stay complete while one course is open.
  const allCoursesWhere = studentMaterialRepository.studentVisibleWhere(enrollments, new Date());
  const courseIds = [...new Set(batches.map((b) => b.course.courseId))];
  const [courseCounts, moduleCounts, modules, categoryCounts] = await Promise.all([
    studentMaterialRepository.getCourseMaterialCounts(allCoursesWhere),
    // Per-module counts use the same complete scope, so a module card's number
    // does not change with whichever module is open.
    studentMaterialRepository.getModuleMaterialCounts(allCoursesWhere),
    studentMaterialRepository.getCourseModules(courseIds),
    studentMaterialRepository.getCategoryCounts(categoryScopeWhere),
  ]);

  const courseMap = new Map();
  batches.forEach((b) => {
    if (!courseMap.has(b.course.courseId)) {
      courseMap.set(b.course.courseId, {
        courseId: b.course.courseId,
        courseName: b.course.courseName,
        durationWeeks: b.course.durationWeeks ?? null,
        coverImageKey: b.course.coverImageKey ?? null,
        materialCount: courseCounts.get(b.course.courseId) || 0,
        batches: [],
        // In the admin's order; empty modules are kept so the student sees
        // "No materials yet" rather than a module silently missing.
        modules: modules
          .filter((m) => m.courseId === b.course.courseId)
          .map((m) => ({
            moduleId: m.moduleId,
            parentModuleId: m.parentModuleId ?? null,
            moduleName: m.moduleName,
            moduleOrder: m.moduleOrder,
            description: m.description ?? null,
            materialCount: moduleCounts.get(m.moduleId) || 0,
          })),
      });
    }
    const entry = courseMap.get(b.course.courseId);
    entry.batches.push({ batchId: b.batchId, batchName: b.batchName });
  });

  return {
    materials: formatted,
    courses: Array.from(courseMap.values()),
    // In the fixed category order, so the filter pills never shuffle
    categories: ALLOWED_CATEGORIES.filter((c) => categoryCounts.get(c)),
    pagination: {
      page: normalizedPage,
      limit: normalizedLimit,
      total,
      totalPages: Math.ceil(total / normalizedLimit) || 0,
    },
  };
}

/**
 * One material, if the student may open it.
 * @param {object} req
 * @returns {Promise<object>}
 */
async function getMaterial(req) {
  const student = await resolveStudentFromReq(req);
  if (!student) {
    throw httpError("A student account is required to view materials", 403);
  }
  const studentId = student.studentId;
  const materialId = toPositiveInt(req.params.materialId, "material ID");

  const enrollments = await studentMaterialRepository.accessibleEnrollments(studentId);
  const visibleWhere = studentMaterialRepository.studentVisibleWhere(enrollments, new Date());

  const material = await studentMaterialRepository.getStudentMaterialById(
    materialId,
    visibleWhere
  );
  if (!material) {
    throw httpError("Material not found", 404);
  }

  const accessEval = await paymentAccessService.evaluateStudentAccess(studentId);
  const access = paymentAccessService.checkMaterialAccess(material, accessEval);

  const progressMap = await studentMaterialRepository.getProgressMap(studentId, [materialId]);

  return formatMaterial(material, progressMap.get(materialId), !access.isAccessible);
}

/**
 * Resolve a material for download, enforcing every rule before handing back a
 * short-lived URL.
 *
 * @param {object} req
 * @returns {Promise<string>} the URL to redirect the browser to
 */
async function getDownloadUrl(req) {
  const student = await resolveStudentFromReq(req);
  if (!student) {
    throw httpError("A student account is required to download materials", 403);
  }
  const studentId = student.studentId;
  const materialId = toPositiveInt(req.params.materialId, "material ID");

  const enrollments = await studentMaterialRepository.accessibleEnrollments(studentId);
  const visibleWhere = studentMaterialRepository.studentVisibleWhere(enrollments, new Date());

  // Enrollment, type, status, visibility and deadline are all enforced here.
  const material = await studentMaterialRepository.getStudentMaterialById(
    materialId,
    visibleWhere
  );
  if (!material) {
    throw httpError("Material not found", 404);
  }

  if (material.allowDownload === false) {
    throw httpError("Downloading this material has been disabled by the administrator", 403);
  }

  const accessEval = await paymentAccessService.evaluateStudentAccess(studentId);
  const access = paymentAccessService.checkMaterialAccess(material, accessEval);
  if (!access.isAccessible) {
    throw httpError(
      "This material is locked because an installment payment is pending. Please settle your installment to unlock.",
      403
    );
  }

  if (!material.fileUrl) {
    throw httpError("Material does not have an associated file", 404);
  }

  if (material.materialType === "LINK") {
    return material.fileUrl;
  }

  const key = storageService.extractKeyFromUrl(material.fileUrl);
  if (!key) {
    // Legacy row that this application does not manage
    return material.fileUrl;
  }

  return await storageService.getSignedDownloadUrl({
    key,
    downloadFileName: material.fileName || undefined,
    // Always saved, images included: reading on screen goes through getViewUrl,
    // so a download never navigates the student away from the LMS.
    inline: false,
  });
}

/**
 * A short-lived URL for reading a PDF or image on screen in the LMS viewer.
 *
 * Every rule of getDownloadUrl applies (enrollment, visibility, deadline,
 * payment) except allowDownload: that setting decides whether a student may
 * keep a copy, not whether they may read the material. The URL is served
 * inline, so the browser displays it rather than saving it.
 *
 * @param {object} req
 * @returns {Promise<{ url: string, materialType: string, mimeType: string|null, fileName: string|null }>}
 */
async function getViewUrl(req) {
  const student = await resolveStudentFromReq(req);
  if (!student) {
    throw httpError("A student account is required to view materials", 403);
  }
  const studentId = student.studentId;
  const materialId = toPositiveInt(req.params.materialId, "material ID");

  const enrollments = await studentMaterialRepository.accessibleEnrollments(studentId);
  const visibleWhere = studentMaterialRepository.studentVisibleWhere(enrollments, new Date());

  const material = await studentMaterialRepository.getStudentMaterialById(materialId, visibleWhere);
  if (!material) {
    throw httpError("Material not found", 404);
  }

  if (!VIEWABLE_TYPES.includes(material.materialType)) {
    throw httpError("This material cannot be viewed on screen", 400);
  }

  const accessEval = await paymentAccessService.evaluateStudentAccess(studentId);
  const access = paymentAccessService.checkMaterialAccess(material, accessEval);
  if (!access.isAccessible) {
    throw httpError(
      "This material is locked because an installment payment is pending. Please settle your installment to unlock.",
      403
    );
  }

  if (!material.fileUrl) {
    throw httpError("Material does not have an associated file", 404);
  }

  const key = storageService.extractKeyFromUrl(material.fileUrl);
  const url = key
    ? await storageService.getSignedDownloadUrl({
        key,
        downloadFileName: material.fileName || undefined,
        inline: true,
      })
    : // Legacy row that this application does not manage
      material.fileUrl;

  return {
    url,
    materialType: material.materialType,
    mimeType: material.mimeType ?? null,
    fileName: material.fileName ?? null,
  };
}

/**
 * Record that a student opened a material.
 *
 * Deliberately separate from recording progress: this only marks that the
 * material was reached, and is never used for course progress, which counts
 * recordings.
 *
 * @param {object} req
 * @returns {Promise<object>}
 */
async function markOpened(req) {
  const student = await resolveStudentFromReq(req);
  if (!student) {
    throw httpError("A student account is required", 403);
  }
  const studentId = student.studentId;
  const materialId = toPositiveInt(req.params.materialId, "material ID");

  const enrollments = await studentMaterialRepository.accessibleEnrollments(studentId);
  const visibleWhere = studentMaterialRepository.studentVisibleWhere(enrollments, new Date());

  const material = await studentMaterialRepository.getStudentMaterialById(
    materialId,
    visibleWhere
  );
  if (!material) {
    throw httpError("Material not found", 404);
  }

  // A material the student cannot open cannot be marked as read either; the
  // lock would otherwise be recorded as progress the student never made.
  const accessEval = await paymentAccessService.evaluateStudentAccess(studentId);
  const access = paymentAccessService.checkMaterialAccess(material, accessEval);
  if (!access.isAccessible) {
    throw httpError(
      "This material is locked because an installment payment is pending. Please settle your installment to unlock.",
      403
    );
  }

  const lastPage =
    req.body && req.body.lastPage !== undefined && req.body.lastPage !== null
      ? Number(req.body.lastPage)
      : undefined;

  return await studentMaterialRepository.upsertProgress(studentId, materialId, {
    isCompleted: true,
    ...(Number.isInteger(lastPage) && lastPage > 0 ? { lastPage } : {}),
  });
}

module.exports = {
  listMaterials,
  getMaterial,
  getDownloadUrl,
  getViewUrl,
  markOpened,
  ALLOWED_CATEGORIES,
  VIEWABLE_TYPES,
};

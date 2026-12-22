const prisma = require("../config/db");

/**
 * The enrollment rule that decides what a student may open.
 *
 * Identical to the rule used by student recordings and announcements: the
 * enrollment must be switched on and not suspended. Kept here so the materials
 * feature cannot drift from the others.
 */
const ACTIVE_ENROLLMENT = {
  accessStatus: "OPEN",
  status: { in: ["ACTIVE", "COMPLETED"] },
};

/**
 * Delivery formats owned by the Materials module. VIDEO is deliberately absent:
 * those rows belong to Recordings and must never surface here.
 */
const STUDENT_MATERIAL_TYPES = ["PDF", "DOCUMENT", "IMAGE", "LINK", "TEXT"];

/**
 * The batches a student can currently open.
 * @param {number} studentId
 * @returns {Promise<number[]>}
 */
async function accessibleBatchIds(studentId) {
  const enrollments = await prisma.enrollment.findMany({
    where: { ...ACTIVE_ENROLLMENT, studentId },
    select: { batchId: true },
  });
  return enrollments.map((e) => e.batchId);
}

/**
 * The batches a student can currently open, with the course and team they belong to in each.
 * @param {number} studentId
 * @returns {Promise<Array<{ batchId: number, courseId: number|null, team: string }>>}
 */
async function accessibleEnrollments(studentId) {
  const rows = await prisma.enrollment.findMany({
    where: { ...ACTIVE_ENROLLMENT, studentId },
    select: {
      batchId: true,
      team: true,
      batch: { select: { courseId: true } },
    },
  });
  return rows.map((e) => ({
    batchId: e.batchId,
    courseId: e.batch?.courseId ?? null,
    team: e.team,
  }));
}

/**
 * Audience clause for one enrollment's team. An unknown team fails closed
 * (only everyone-materials match).
 * @param {string|null} team
 * @returns {object}
 */
function audienceWhere(team) {
  return team
    ? { OR: [{ audienceTeams: { isEmpty: true } }, { audienceTeams: { has: team } }] }
    : { audienceTeams: { isEmpty: true } };
}

/**
 * The where-clause describing every material a student may see.
 *
 * Mirrors the recordings rule with the type axis inverted, and hides anything
 * past its access deadline. A student sees:
 *   1. Materials attached to any batch they are enrolled in, AND
 *   2. Course-wide materials (batchId = null) for any course they are enrolled
 *      in (including materials uploaded before the student or batch existed).
 *
 * Within each enrollment, a material is visible when it is aimed at everyone
 * (empty audience) or at the student's own team there. Plain batch ids carry no
 * team, so for those only everyone-materials match.
 *
 * @param {Array<number|{ batchId: number, courseId?: number|null, team?: string|null }>} enrollments
 * @param {Date} now
 * @returns {object}
 */
function studentVisibleWhere(enrollments, now) {
  const scopes = enrollments.map((e) =>
    typeof e === "number"
      ? { batchId: e, courseId: null, team: null }
      : {
          batchId: e.batchId,
          courseId: e.courseId ?? e.batch?.courseId ?? null,
          team: e.team ?? null,
        }
  );

  const accessScopes = [];
  for (const { batchId, courseId, team } of scopes) {
    const teamRule = audienceWhere(team);
    accessScopes.push({ batchId, ...teamRule });
    if (courseId) {
      accessScopes.push({
        batchId: null,
        module: { courseId },
        ...teamRule,
      });
    }
  }

  return {
    materialType: { in: STUDENT_MATERIAL_TYPES },
    status: "ACTIVE",
    visibility: "VISIBLE",
    OR: [{ deadlineAt: null }, { deadlineAt: { gt: now } }],
    // Kept under AND so query filters (courseId, batchId, etc.) cannot drop the
    // enrollment membership or team rules. A module switched off by the admin
    // hides its materials everywhere: lists, counts and direct links; a main
    // module switched off hides its sub-modules too.
    AND: [{ OR: accessScopes }, { module: { status: "ACTIVE", OR: [{ parentModuleId: null }, { parent: { status: "ACTIVE" } }] } }],
  };
}

const MATERIAL_INCLUDE = {
  module: {
    select: {
      moduleId: true,
      moduleName: true,
      moduleOrder: true,
      courseId: true,
      course: { select: { courseId: true, courseName: true } },
    },
  },
  batch: {
    select: {
      batchId: true,
      batchName: true,
      courseId: true,
      course: { select: { courseId: true, courseName: true } },
    },
  },
};

/**
 * Paginated materials a student may open.
 * @param {object} params
 * @returns {Promise<{ total: number, materials: object[] }>}
 */
async function getStudentMaterials({ where, skip, take, orderBy }) {
  const [total, materials] = await Promise.all([
    prisma.lectureMaterial.count({ where }),
    prisma.lectureMaterial.findMany({
      where,
      orderBy: orderBy || [{ uploadedAt: "desc" }],
      ...(skip !== undefined && { skip }),
      ...(take !== undefined && { take }),
      include: MATERIAL_INCLUDE,
    }),
  ]);

  return { total, materials };
}

/**
 * One material, but only if the student may open it.
 *
 * findFirst with the full visibility clause means an id the student has no
 * claim to simply returns null, so a guessed id cannot confirm a material
 * exists.
 *
 * @param {number} materialId
 * @param {object} visibleWhere
 * @returns {Promise<object|null>}
 */
async function getStudentMaterialById(materialId, visibleWhere) {
  return await prisma.lectureMaterial.findFirst({
    where: { materialId, ...visibleWhere },
    include: MATERIAL_INCLUDE,
  });
}

/**
 * How many visible materials sit in each week, for one set of filters.
 *
 * Grouped in the database rather than counted from a page of results, so the
 * week rail is complete even when the materials themselves are paginated.
 *
 * @param {object} where
 * @returns {Promise<Array<{ weekNumber: number|null, count: number }>>}
 */
async function getWeekSummary(where) {
  const rows = await prisma.lectureMaterial.groupBy({
    by: ["weekNumber"],
    where,
    _count: { _all: true },
  });

  return rows
    .map((row) => ({ weekNumber: row.weekNumber ?? null, count: row._count._all }))
    .sort((a, b) => {
      // Unfiled materials sort after every numbered week.
      if (a.weekNumber === null) return 1;
      if (b.weekNumber === null) return -1;
      return a.weekNumber - b.weekNumber;
    });
}

/**
 * How many visible materials each batch holds, so callers that count per batch
 * can do so without loading full material records.
 *
 * @param {object} where
 * @returns {Promise<Map<number, number>>}
 */
async function getBatchMaterialCounts(where) {
  const rows = await prisma.lectureMaterial.groupBy({
    by: ["batchId"],
    where,
    _count: { _all: true },
  });

  return new Map(rows.map((row) => [row.batchId, row._count._all]));
}

/**
 * How many visible materials each course holds (including both batch-specific
 * and course-wide materials where batchId is null), counted once per material.
 *
 * @param {object} where
 * @returns {Promise<Map<number, number>>}
 */
async function getCourseMaterialCounts(where) {
  const rows = await prisma.lectureMaterial.findMany({
    where,
    select: {
      module: { select: { courseId: true } },
    },
  });

  const counts = new Map();
  for (const row of rows) {
    const cid = row.module?.courseId;
    if (cid != null) {
      counts.set(cid, (counts.get(cid) || 0) + 1);
    }
  }
  return counts;
}

/**
 * How many visible materials each module holds, for the module cards.
 *
 * @param {object} where
 * @returns {Promise<Map<number, number>>}
 */
async function getModuleMaterialCounts(where) {
  const rows = await prisma.lectureMaterial.groupBy({
    by: ["moduleId"],
    where,
    _count: { _all: true },
  });

  return new Map(rows.map((row) => [row.moduleId, row._count._all]));
}

/**
 * How many visible materials each category holds, as a Map keyed by category.
 *
 * @param {object} where
 * @returns {Promise<Map<string, number>>}
 */
async function getCategoryCounts(where) {
  const rows = await prisma.lectureMaterial.groupBy({
    by: ["category"],
    where,
    _count: { _all: true },
  });

  return new Map(rows.map((row) => [row.category, row._count._all]));
}

/**
 * The active modules of a set of courses, in the order the admin arranged them.
 * Modules with no materials are included: the student sees them as empty.
 *
 * @param {number[]} courseIds
 * @returns {Promise<object[]>}
 */
async function getCourseModules(courseIds) {
  if (courseIds.length === 0) return [];

  return await prisma.module.findMany({
    // Only modules that hold materials
    where: {
      courseId: { in: courseIds },
      contentType: { in: ["MATERIALS", "BOTH"] },
      ...{ status: "ACTIVE", OR: [{ parentModuleId: null }, { parent: { status: "ACTIVE" } }] },
    },
    select: {
      moduleId: true,
      parentModuleId: true,
      courseId: true,
      moduleName: true,
      moduleOrder: true,
      description: true,
    },
    orderBy: [{ moduleOrder: "asc" }, { moduleId: "asc" }],
  });
}

/**
 * The courses a student is enrolled in, with their batches.
 * Used to group the materials list and to drive the course filter.
 *
 * @param {number} studentId
 * @returns {Promise<object[]>}
 */
async function getEnrolledCourses(studentId) {
  const enrollments = await prisma.enrollment.findMany({
    where: { ...ACTIVE_ENROLLMENT, studentId },
    select: {
      batch: {
        select: {
          batchId: true,
          batchName: true,
          course: {
            select: { courseId: true, courseName: true, durationWeeks: true, coverImageKey: true },
          },
        },
      },
    },
    orderBy: { enrolledAt: "desc" },
  });

  return enrollments
    .map((e) => e.batch)
    .filter((b) => b && b.course);
}

/**
 * The student's progress rows for a set of materials, so the list can show
 * which ones have been opened.
 *
 * @param {number} studentId
 * @param {number[]} materialIds
 * @returns {Promise<Map<number, object>>}
 */
async function getProgressMap(studentId, materialIds) {
  if (materialIds.length === 0) return new Map();

  const rows = await prisma.materialProgress.findMany({
    where: { studentId, materialId: { in: materialIds } },
  });

  return new Map(rows.map((r) => [r.materialId, r]));
}

/**
 * Record that a student opened a material.
 *
 * Upsert keyed on the unique (studentId, materialId) pair, so repeated opens
 * update one row rather than accumulating history.
 *
 * @param {number} studentId
 * @param {number} materialId
 * @param {object} data
 * @returns {Promise<object>}
 */
async function upsertProgress(studentId, materialId, data = {}) {
  return await prisma.materialProgress.upsert({
    where: { studentId_materialId: { studentId, materialId } },
    create: {
      studentId,
      materialId,
      isCompleted: data.isCompleted ?? true,
      lastPage: data.lastPage ?? null,
    },
    update: {
      ...(data.isCompleted !== undefined && { isCompleted: data.isCompleted }),
      ...(data.lastPage !== undefined && { lastPage: data.lastPage }),
    },
  });
}

module.exports = {
  ACTIVE_ENROLLMENT,
  STUDENT_MATERIAL_TYPES,
  accessibleBatchIds,
  accessibleEnrollments,
  studentVisibleWhere,
  getStudentMaterials,
  getStudentMaterialById,
  getEnrolledCourses,
  getWeekSummary,
  getBatchMaterialCounts,
  getCourseMaterialCounts,
  getModuleMaterialCounts,
  getCategoryCounts,
  getCourseModules,
  getProgressMap,
  upsertProgress,
};

const courseRepository = require("../repositories/course.repository");

// The public course catalogue: every ACTIVE course, paid and free, in a shape
// partner websites (e.g. the institute's marketing site) can render directly.
// Everything returned here is visible to anonymous callers.

const METADATA_PATTERN = /<!--\s*METADATA:\s*(\{[\s\S]*?\})\s*-->/i;
const METADATA_STRIP_PATTERN = /<!--\s*METADATA:[\s\S]*?-->/gi;

const MAX_SHORT_TEXT_LENGTH = 150;
const MAX_LIST_ITEM_LENGTH = 300;
const MAX_LIST_ITEMS = 20;

function httpError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function parseCourseId(courseIdParam) {
  const courseId = Number(courseIdParam);
  if (!Number.isInteger(courseId) || courseId <= 0) {
    throw httpError("Invalid course ID. Must be a positive integer");
  }
  return courseId;
}

function cleanText(value, maxLength) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.length > maxLength ? trimmed.slice(0, maxLength) : trimmed;
}

function cleanList(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => cleanText(item, MAX_LIST_ITEM_LENGTH))
    .filter(Boolean)
    .slice(0, MAX_LIST_ITEMS);
}

/**
 * Split a course description into its readable synopsis and the overview
 * fields the admin stores in a hidden <!-- METADATA: {...} --> tag. Only known
 * fields of the expected types are kept, so nothing else in the tag is exposed.
 *
 * @param {string|null|undefined} description
 * @returns {{synopsis: string, level: string|null, instructor: string|null, deliveryModes: string[], whoCanApply: string[]}}
 */
function parseCourseOverview(description) {
  const overview = { synopsis: "", level: null, instructor: null, deliveryModes: [], whoCanApply: [] };
  if (!description) return overview;

  overview.synopsis = description.replace(METADATA_STRIP_PATTERN, "").trim();

  const match = description.match(METADATA_PATTERN);
  if (!match) return overview;

  let meta;
  try {
    meta = JSON.parse(match[1]);
  } catch {
    return overview;
  }
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return overview;

  overview.level = cleanText(meta.level, MAX_SHORT_TEXT_LENGTH);
  overview.instructor = cleanText(meta.instructor, MAX_SHORT_TEXT_LENGTH);
  overview.deliveryModes = cleanList(meta.deliveryModes);
  overview.whoCanApply = cleanList(meta.whoCanApply);
  return overview;
}

function toPublicCatalogueCourse(course) {
  const overview = parseCourseOverview(course.description);

  return {
    courseId: course.courseId,
    courseName: course.courseName,
    ...overview,
    durationWeeks: course.durationWeeks,
    isFree: course.isFree,
    currencyCode: course.currencyCode,
    coverImageKey: course.coverImageKey,
    createdAt: course.createdAt,
    modules: course.modules.map((m) => ({ moduleName: m.moduleName, moduleOrder: m.moduleOrder })),
    // Free courses carry no prices, so a stale option row can never price one
    deliveryOptions: course.isFree
      ? []
      : course.deliveryOptions.map((o) => ({ format: o.format, mode: o.mode, price: Number(o.price) })),
  };
}

/**
 * Every active course, for the public catalogue
 * @returns {Promise<Array<object>>}
 */
async function listPublicCourses() {
  const courses = await courseRepository.getPublicCatalogueCourses();
  return courses.map(toPublicCatalogueCourse);
}

/**
 * One active course, for the public catalogue. Inactive and draft courses
 * answer 404 so the public route cannot be used to probe them.
 * @param {string|number} courseIdParam
 * @returns {Promise<object>}
 */
async function getPublicCourse(courseIdParam) {
  const courseId = parseCourseId(courseIdParam);
  const [course] = await courseRepository.getPublicCatalogueCourses({ courseId });
  if (!course) throw httpError("Course not found", 404);
  return toPublicCatalogueCourse(course);
}

module.exports = {
  parseCourseOverview,
  listPublicCourses,
  getPublicCourse,
};

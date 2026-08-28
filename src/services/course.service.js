const courseRepository = require("../repositories/course.repository");

const ALLOWED_COURSE_STATUSES = ["ACTIVE", "INACTIVE", "DRAFT"];
const ALLOWED_SORT_FIELDS = ["createdAt", "courseName", "price", "durationWeeks"];
const ALLOWED_SORT_ORDERS = ["asc", "desc"];

/**
 * Validate and create a new course (LMS-COURSE-01)
 * @param {object} inputData
 * @returns {Promise<object>}
 */
async function createCourse(inputData) {
  if (!inputData || typeof inputData !== "object") {
    const error = new Error("Request body is required");
    error.statusCode = 400;
    throw error;
  }

  const { courseName, description, price, durationWeeks, status } = inputData;

  // 1. Validate courseName
  if (!courseName || typeof courseName !== "string" || courseName.trim().length === 0) {
    const error = new Error("Course name is required and cannot be empty");
    error.statusCode = 400;
    throw error;
  }
  const normalizedCourseName = courseName.trim();

  // 2. Validate price
  if (price === undefined || price === null || price === "" || isNaN(Number(price))) {
    const error = new Error("Price is required and must be a valid number");
    error.statusCode = 400;
    throw error;
  }
  const numericPrice = Number(price);
  if (numericPrice < 0) {
    const error = new Error("Price must be a valid non-negative number");
    error.statusCode = 400;
    throw error;
  }

  // 3. Validate durationWeeks
  if (
    durationWeeks === undefined ||
    durationWeeks === null ||
    durationWeeks === "" ||
    !Number.isInteger(Number(durationWeeks)) ||
    Number(durationWeeks) < 1
  ) {
    const error = new Error("Duration in weeks is required and must be a positive integer (at least 1)");
    error.statusCode = 400;
    throw error;
  }
  const normalizedDurationWeeks = Number(durationWeeks);

  // 4. Validate & Normalize status
  let normalizedStatus = "DRAFT";
  if (status !== undefined && status !== null && status !== "") {
    if (typeof status !== "string") {
      const error = new Error(`Invalid course status. Allowed values are: ${ALLOWED_COURSE_STATUSES.join(", ")}`);
      error.statusCode = 400;
      throw error;
    }
    const upperStatus = status.trim().toUpperCase();
    if (!ALLOWED_COURSE_STATUSES.includes(upperStatus)) {
      const error = new Error(`Invalid course status. Allowed values are: ${ALLOWED_COURSE_STATUSES.join(", ")}`);
      error.statusCode = 400;
      throw error;
    }
    normalizedStatus = upperStatus;
  }

  // 5. Normalize description
  let normalizedDescription = null;
  if (description !== undefined && description !== null && typeof description === "string") {
    const trimmed = description.trim();
    normalizedDescription = trimmed.length > 0 ? trimmed : null;
  }

  // 6. Build sanitized payload for repository
  const coursePayload = {
    courseName: normalizedCourseName,
    description: normalizedDescription,
    price: numericPrice,
    durationWeeks: normalizedDurationWeeks,
    status: normalizedStatus,
  };

  return await courseRepository.createCourse(coursePayload);
}

/**
 * Retrieve and filter courses (LMS-COURSE-02)
 * @param {object} queryParams
 * @returns {Promise<Array<object>>}
 */
async function getCourses(queryParams = {}) {
  const {
    search,
    status,
    minPrice,
    maxPrice,
    minDurationWeeks,
    maxDurationWeeks,
    sortBy = "createdAt",
    sortOrder = "desc",
  } = queryParams;

  const where = {};

  // 1. Text search across courseName and description
  if (search !== undefined && search !== null && typeof search === "string") {
    const trimmedSearch = search.trim();
    if (trimmedSearch.length > 0) {
      where.OR = [
        { courseName: { contains: trimmedSearch, mode: "insensitive" } },
        { description: { contains: trimmedSearch, mode: "insensitive" } },
      ];
    }
  }

  // 2. Status filter validation
  if (status !== undefined && status !== null && status !== "") {
    if (typeof status !== "string") {
      const error = new Error(`Invalid course status. Allowed values are: ${ALLOWED_COURSE_STATUSES.join(", ")}`);
      error.statusCode = 400;
      throw error;
    }
    const upperStatus = status.trim().toUpperCase();
    if (!ALLOWED_COURSE_STATUSES.includes(upperStatus)) {
      const error = new Error(`Invalid course status. Allowed values are: ${ALLOWED_COURSE_STATUSES.join(", ")}`);
      error.statusCode = 400;
      throw error;
    }
    where.status = upperStatus;
  }

  // 3. Price range validation
  let numMinPrice;
  let numMaxPrice;

  if (minPrice !== undefined && minPrice !== null && minPrice !== "") {
    numMinPrice = Number(minPrice);
    if (isNaN(numMinPrice) || numMinPrice < 0) {
      const error = new Error("Minimum price must be a valid non-negative number");
      error.statusCode = 400;
      throw error;
    }
  }

  if (maxPrice !== undefined && maxPrice !== null && maxPrice !== "") {
    numMaxPrice = Number(maxPrice);
    if (isNaN(numMaxPrice) || numMaxPrice < 0) {
      const error = new Error("Maximum price must be a valid non-negative number");
      error.statusCode = 400;
      throw error;
    }
  }

  if (numMinPrice !== undefined && numMaxPrice !== undefined && numMinPrice > numMaxPrice) {
    const error = new Error("Minimum price cannot be greater than maximum price");
    error.statusCode = 400;
    throw error;
  }

  if (numMinPrice !== undefined || numMaxPrice !== undefined) {
    where.price = {};
    if (numMinPrice !== undefined) where.price.gte = numMinPrice;
    if (numMaxPrice !== undefined) where.price.lte = numMaxPrice;
  }

  // 4. Duration range validation
  let numMinDuration;
  let numMaxDuration;

  if (minDurationWeeks !== undefined && minDurationWeeks !== null && minDurationWeeks !== "") {
    numMinDuration = Number(minDurationWeeks);
    if (!Number.isInteger(numMinDuration) || numMinDuration < 1) {
      const error = new Error("Minimum duration in weeks must be a positive integer (at least 1)");
      error.statusCode = 400;
      throw error;
    }
  }

  if (maxDurationWeeks !== undefined && maxDurationWeeks !== null && maxDurationWeeks !== "") {
    numMaxDuration = Number(maxDurationWeeks);
    if (!Number.isInteger(numMaxDuration) || numMaxDuration < 1) {
      const error = new Error("Maximum duration in weeks must be a positive integer (at least 1)");
      error.statusCode = 400;
      throw error;
    }
  }

  if (numMinDuration !== undefined && numMaxDuration !== undefined && numMinDuration > numMaxDuration) {
    const error = new Error("Minimum duration weeks cannot be greater than maximum duration weeks");
    error.statusCode = 400;
    throw error;
  }

  if (numMinDuration !== undefined || numMaxDuration !== undefined) {
    where.durationWeeks = {};
    if (numMinDuration !== undefined) where.durationWeeks.gte = numMinDuration;
    if (numMaxDuration !== undefined) where.durationWeeks.lte = numMaxDuration;
  }

  // 5. Sorting validation
  if (!ALLOWED_SORT_FIELDS.includes(sortBy)) {
    const error = new Error(`Invalid sortBy field. Allowed fields are: ${ALLOWED_SORT_FIELDS.join(", ")}`);
    error.statusCode = 400;
    throw error;
  }

  const normalizedSortOrder = typeof sortOrder === "string" ? sortOrder.trim().toLowerCase() : "desc";
  if (!ALLOWED_SORT_ORDERS.includes(normalizedSortOrder)) {
    const error = new Error(`Invalid sortOrder. Allowed values are: ${ALLOWED_SORT_ORDERS.join(", ")}`);
    error.statusCode = 400;
    throw error;
  }

  const orderBy = {
    [sortBy]: normalizedSortOrder,
  };

  return await courseRepository.getCourses({ where, orderBy });
}

/**
 * Retrieve single course by ID (LMS-COURSE-02)
 * @param {string|number} courseIdParam
 * @returns {Promise<object>}
 */
async function getCourseById(courseIdParam) {
  if (
    courseIdParam === undefined ||
    courseIdParam === null ||
    courseIdParam === "" ||
    !Number.isInteger(Number(courseIdParam)) ||
    Number(courseIdParam) <= 0
  ) {
    const error = new Error("Invalid course ID. Must be a positive integer");
    error.statusCode = 400;
    throw error;
  }

  const numericCourseId = Number(courseIdParam);
  const course = await courseRepository.getCourseById(numericCourseId);

  if (!course) {
    const error = new Error("Course not found");
    error.statusCode = 404;
    throw error;
  }

  return course;
}

module.exports = {
  createCourse,
  getCourses,
  getCourseById,
  ALLOWED_COURSE_STATUSES,
  ALLOWED_SORT_FIELDS,
  ALLOWED_SORT_ORDERS,
};

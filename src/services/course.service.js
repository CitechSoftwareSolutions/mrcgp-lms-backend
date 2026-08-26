const courseRepository = require("../repositories/course.repository");

const ALLOWED_COURSE_STATUSES = ["ACTIVE", "INACTIVE", "DRAFT"];

/**
 * Validate and create a new course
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

module.exports = {
  createCourse,
  ALLOWED_COURSE_STATUSES,
};

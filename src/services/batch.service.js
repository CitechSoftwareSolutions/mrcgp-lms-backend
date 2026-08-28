const batchRepository = require("../repositories/batch.repository");

const ALLOWED_ACCESS_STATUSES = ["OPEN", "CLOSED"];
const ALLOWED_BATCH_STATUSES = ["ACTIVE", "INACTIVE", "COMPLETED"];

/**
 * Validate and create a new batch (LMS-BATCH-01)
 * @param {object} inputData
 * @returns {Promise<object>}
 */
async function createBatch(inputData) {
  if (!inputData || typeof inputData !== "object" || Array.isArray(inputData)) {
    const error = new Error("Request body is required");
    error.statusCode = 400;
    throw error;
  }

  const {
    courseId,
    batchName,
    startDate,
    endDate,
    capacity,
    accessStatus,
    status,
    batchId,
    createdAt,
  } = inputData;

  // 1. Reject client-supplied generated fields
  if (batchId !== undefined || createdAt !== undefined) {
    const error = new Error("System-generated fields (batchId, createdAt) cannot be supplied");
    error.statusCode = 400;
    throw error;
  }

  // 2. Validate courseId
  if (
    courseId === undefined ||
    courseId === null ||
    courseId === "" ||
    !Number.isInteger(Number(courseId)) ||
    Number(courseId) <= 0
  ) {
    const error = new Error("Course ID is required and must be a positive integer");
    error.statusCode = 400;
    throw error;
  }
  const numericCourseId = Number(courseId);

  // 3. Validate batchName
  if (
    batchName === undefined ||
    batchName === null ||
    typeof batchName !== "string" ||
    batchName.trim().length === 0
  ) {
    const error = new Error("Batch name is required and cannot be empty");
    error.statusCode = 400;
    throw error;
  }
  const normalizedBatchName = batchName.trim();

  // 4. Validate startDate
  let normalizedStartDate = null;
  if (startDate !== undefined && startDate !== null && startDate !== "") {
    const parsedStart = new Date(startDate);
    if (isNaN(parsedStart.getTime())) {
      const error = new Error("Start date must be a valid date");
      error.statusCode = 400;
      throw error;
    }
    normalizedStartDate = parsedStart;
  }

  // 5. Validate endDate
  let normalizedEndDate = null;
  if (endDate !== undefined && endDate !== null && endDate !== "") {
    const parsedEnd = new Date(endDate);
    if (isNaN(parsedEnd.getTime())) {
      const error = new Error("End date must be a valid date");
      error.statusCode = 400;
      throw error;
    }
    normalizedEndDate = parsedEnd;
  }

  // 6. Validate date order (endDate should not precede startDate)
  if (normalizedStartDate && normalizedEndDate) {
    if (normalizedEndDate < normalizedStartDate) {
      const error = new Error("End date cannot be earlier than start date");
      error.statusCode = 400;
      throw error;
    }
  }

  // 7. Validate capacity
  if (
    capacity === undefined ||
    capacity === null ||
    capacity === "" ||
    !Number.isInteger(Number(capacity)) ||
    Number(capacity) <= 0
  ) {
    const error = new Error("Capacity is required and must be a positive integer (at least 1)");
    error.statusCode = 400;
    throw error;
  }
  const normalizedCapacity = Number(capacity);

  // 8. Validate & Normalize accessStatus
  let normalizedAccessStatus = "OPEN";
  if (accessStatus !== undefined && accessStatus !== null && accessStatus !== "") {
    if (typeof accessStatus !== "string") {
      const error = new Error(`Invalid access status. Allowed values are: ${ALLOWED_ACCESS_STATUSES.join(", ")}`);
      error.statusCode = 400;
      throw error;
    }
    const upperAccess = accessStatus.trim().toUpperCase();
    if (!ALLOWED_ACCESS_STATUSES.includes(upperAccess)) {
      const error = new Error(`Invalid access status. Allowed values are: ${ALLOWED_ACCESS_STATUSES.join(", ")}`);
      error.statusCode = 400;
      throw error;
    }
    normalizedAccessStatus = upperAccess;
  }

  // 9. Validate & Normalize status
  let normalizedStatus = "ACTIVE";
  if (status !== undefined && status !== null && status !== "") {
    if (typeof status !== "string") {
      const error = new Error(`Invalid batch status. Allowed values are: ${ALLOWED_BATCH_STATUSES.join(", ")}`);
      error.statusCode = 400;
      throw error;
    }
    const upperStatus = status.trim().toUpperCase();
    if (!ALLOWED_BATCH_STATUSES.includes(upperStatus)) {
      const error = new Error(`Invalid batch status. Allowed values are: ${ALLOWED_BATCH_STATUSES.join(", ")}`);
      error.statusCode = 400;
      throw error;
    }
    normalizedStatus = upperStatus;
  }

  // 10. Verify referenced Course exists
  const referencedCourse = await batchRepository.getCourseById(numericCourseId);
  if (!referencedCourse) {
    const error = new Error("Referenced course not found");
    error.statusCode = 404;
    throw error;
  }

  // 11. Create batch via repository
  const batchPayload = {
    courseId: numericCourseId,
    batchName: normalizedBatchName,
    startDate: normalizedStartDate,
    endDate: normalizedEndDate,
    capacity: normalizedCapacity,
    accessStatus: normalizedAccessStatus,
    status: normalizedStatus,
  };

  return await batchRepository.createBatch(batchPayload);
}

module.exports = {
  createBatch,
  ALLOWED_ACCESS_STATUSES,
  ALLOWED_BATCH_STATUSES,
};

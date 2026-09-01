const { isNonEmptyString } = require("../utils/validation.util");

const ALLOWED_ACCESS_STATUSES = ["OPEN", "CLOSED"];
const ALLOWED_ENROLLMENT_STATUSES = ["ACTIVE", "SUSPENDED", "COMPLETED"];

/**
 * Middleware to validate single batch assignment payload
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
function validateBatchAssignment(req, res, next) {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    return res.status(400).json({
      success: false,
      message: "Request body is required and must be an object",
    });
  }

  const { batchId, accessStatus, status } = req.body;
  const errors = {};

  // 1. batchId validation
  if (batchId === undefined || batchId === null || batchId === "") {
    errors.batchId = "batchId is required";
  } else {
    const parsedBatchId = parseInt(batchId, 10);
    if (isNaN(parsedBatchId) || parsedBatchId <= 0) {
      errors.batchId = "batchId must be a valid positive integer";
    }
  }

  // 2. accessStatus validation (optional)
  if (accessStatus !== undefined && accessStatus !== null && accessStatus !== "") {
    const upperAccess = typeof accessStatus === "string" ? accessStatus.trim().toUpperCase() : "";
    if (!ALLOWED_ACCESS_STATUSES.includes(upperAccess)) {
      errors.accessStatus = `Invalid accessStatus. Allowed values: ${ALLOWED_ACCESS_STATUSES.join(", ")}`;
    } else {
      req.body.accessStatus = upperAccess;
    }
  }

  // 3. status validation (optional)
  if (status !== undefined && status !== null && status !== "") {
    const upperStatus = typeof status === "string" ? status.trim().toUpperCase() : "";
    if (!ALLOWED_ENROLLMENT_STATUSES.includes(upperStatus)) {
      errors.status = `Invalid status. Allowed values: ${ALLOWED_ENROLLMENT_STATUSES.join(", ")}`;
    } else {
      req.body.status = upperStatus;
    }
  }

  if (Object.keys(errors).length > 0) {
    return res.status(400).json({
      success: false,
      message: "Validation failed",
      errors,
    });
  }

  next();
}

/**
 * Middleware to validate bulk batch assignment payload
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
function validateBulkBatchAssignment(req, res, next) {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    return res.status(400).json({
      success: false,
      message: "Request body is required and must be an object",
    });
  }

  const { batchId, studentIds, accessStatus, status } = req.body;
  const errors = {};

  // 1. batchId validation
  if (batchId === undefined || batchId === null || batchId === "") {
    errors.batchId = "batchId is required";
  } else {
    const parsedBatchId = parseInt(batchId, 10);
    if (isNaN(parsedBatchId) || parsedBatchId <= 0) {
      errors.batchId = "batchId must be a valid positive integer";
    }
  }

  // 2. studentIds validation
  if (!studentIds || !Array.isArray(studentIds) || studentIds.length === 0) {
    errors.studentIds = "studentIds must be a non-empty array of positive integers";
  } else {
    const invalidIds = studentIds.filter((id) => isNaN(parseInt(id, 10)) || parseInt(id, 10) <= 0);
    if (invalidIds.length > 0) {
      errors.studentIds = "All elements in studentIds must be valid positive integers";
    }
  }

  // 3. accessStatus validation (optional)
  if (accessStatus !== undefined && accessStatus !== null && accessStatus !== "") {
    const upperAccess = typeof accessStatus === "string" ? accessStatus.trim().toUpperCase() : "";
    if (!ALLOWED_ACCESS_STATUSES.includes(upperAccess)) {
      errors.accessStatus = `Invalid accessStatus. Allowed values: ${ALLOWED_ACCESS_STATUSES.join(", ")}`;
    } else {
      req.body.accessStatus = upperAccess;
    }
  }

  // 4. status validation (optional)
  if (status !== undefined && status !== null && status !== "") {
    const upperStatus = typeof status === "string" ? status.trim().toUpperCase() : "";
    if (!ALLOWED_ENROLLMENT_STATUSES.includes(upperStatus)) {
      errors.status = `Invalid status. Allowed values: ${ALLOWED_ENROLLMENT_STATUSES.join(", ")}`;
    } else {
      req.body.status = upperStatus;
    }
  }

  if (Object.keys(errors).length > 0) {
    return res.status(400).json({
      success: false,
      message: "Validation failed",
      errors,
    });
  }

  next();
}

/**
 * Middleware to validate enrollment update payload (giving/blocking access or status change)
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
function validateUpdateEnrollment(req, res, next) {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    return res.status(400).json({
      success: false,
      message: "Request body is required and must be an object",
    });
  }

  const { accessStatus, status } = req.body;
  const errors = {};

  if (accessStatus === undefined && status === undefined) {
    return res.status(400).json({
      success: false,
      message: "At least one of accessStatus or status must be provided for update",
    });
  }

  if (accessStatus !== undefined && accessStatus !== null) {
    const upperAccess = typeof accessStatus === "string" ? accessStatus.trim().toUpperCase() : "";
    if (!ALLOWED_ACCESS_STATUSES.includes(upperAccess)) {
      errors.accessStatus = `Invalid accessStatus. Allowed values: ${ALLOWED_ACCESS_STATUSES.join(", ")}`;
    } else {
      req.body.accessStatus = upperAccess;
    }
  }

  if (status !== undefined && status !== null) {
    const upperStatus = typeof status === "string" ? status.trim().toUpperCase() : "";
    if (!ALLOWED_ENROLLMENT_STATUSES.includes(upperStatus)) {
      errors.status = `Invalid status. Allowed values: ${ALLOWED_ENROLLMENT_STATUSES.join(", ")}`;
    } else {
      req.body.status = upperStatus;
    }
  }

  if (Object.keys(errors).length > 0) {
    return res.status(400).json({
      success: false,
      message: "Validation failed",
      errors,
    });
  }

  next();
}

module.exports = {
  validateBatchAssignment,
  validateBulkBatchAssignment,
  validateUpdateEnrollment,
  ALLOWED_ACCESS_STATUSES,
  ALLOWED_ENROLLMENT_STATUSES,
};

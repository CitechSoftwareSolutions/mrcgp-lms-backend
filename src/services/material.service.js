const materialRepository = require("../repositories/material.repository");
const storageService = require("./storage.service");

const ALLOWED_MATERIAL_TYPES = ["VIDEO", "PDF", "LINK", "DOCUMENT"];
const ALLOWED_VISIBILITY_VALUES = ["VISIBLE", "HIDDEN"];
const ALLOWED_STATUS_VALUES = ["ACTIVE", "INACTIVE"];

const ALLOWED_DOCUMENT_MIMES = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/plain",
  "text/csv",
  "application/rtf",
  "application/zip",
];

/**
 * Validate and create a new LectureMaterial (LMS-MAT-02)
 * @param {object} inputData
 * @param {Express.Multer.File} [file]
 * @param {number} uploaderId
 * @returns {Promise<object>}
 */
async function createMaterial(inputData, file, uploaderId) {
  if (!inputData || typeof inputData !== "object") {
    const error = new Error("Request body is required");
    error.statusCode = 400;
    throw error;
  }

  const {
    moduleId,
    batchId,
    materialType,
    title,
    fileUrl,
    durationSecs,
    pageCount,
    version,
    visibility,
    deadlineAt,
    status,
  } = inputData;

  // 1. Validate uploaderId from auth token
  if (!uploaderId || !Number.isInteger(Number(uploaderId)) || Number(uploaderId) <= 0) {
    const error = new Error("Authenticated user ID is required");
    error.statusCode = 401;
    throw error;
  }
  const numericUploaderId = Number(uploaderId);

  // 2. Validate moduleId
  if (
    moduleId === undefined ||
    moduleId === null ||
    moduleId === "" ||
    !Number.isInteger(Number(moduleId)) ||
    Number(moduleId) <= 0
  ) {
    const error = new Error("Module ID is required and must be a positive integer");
    error.statusCode = 400;
    throw error;
  }
  const numericModuleId = Number(moduleId);

  // 3. Validate batchId
  if (
    batchId === undefined ||
    batchId === null ||
    batchId === "" ||
    !Number.isInteger(Number(batchId)) ||
    Number(batchId) <= 0
  ) {
    const error = new Error("Batch ID is required and must be a positive integer");
    error.statusCode = 400;
    throw error;
  }
  const numericBatchId = Number(batchId);

  // 4. Validate title
  if (
    title === undefined ||
    title === null ||
    typeof title !== "string" ||
    title.trim().length === 0
  ) {
    const error = new Error("Title is required and cannot be empty");
    error.statusCode = 400;
    throw error;
  }
  const normalizedTitle = title.trim();

  // 5. Validate materialType
  if (
    materialType === undefined ||
    materialType === null ||
    typeof materialType !== "string"
  ) {
    const error = new Error(`Invalid material type. Allowed values are: ${ALLOWED_MATERIAL_TYPES.join(", ")}`);
    error.statusCode = 400;
    throw error;
  }
  const upperMaterialType = materialType.trim().toUpperCase();
  if (!ALLOWED_MATERIAL_TYPES.includes(upperMaterialType)) {
    const error = new Error(`Invalid material type. Allowed values are: ${ALLOWED_MATERIAL_TYPES.join(", ")}`);
    error.statusCode = 400;
    throw error;
  }

  // 6. Validate visibility
  let normalizedVisibility = "VISIBLE";
  if (visibility !== undefined && visibility !== null && visibility !== "") {
    if (typeof visibility !== "string") {
      const error = new Error(`Invalid visibility. Allowed values are: ${ALLOWED_VISIBILITY_VALUES.join(", ")}`);
      error.statusCode = 400;
      throw error;
    }
    const upperVis = visibility.trim().toUpperCase();
    if (!ALLOWED_VISIBILITY_VALUES.includes(upperVis)) {
      const error = new Error(`Invalid visibility. Allowed values are: ${ALLOWED_VISIBILITY_VALUES.join(", ")}`);
      error.statusCode = 400;
      throw error;
    }
    normalizedVisibility = upperVis;
  }

  // 7. Validate status
  let normalizedStatus = "ACTIVE";
  if (status !== undefined && status !== null && status !== "") {
    if (typeof status !== "string") {
      const error = new Error(`Invalid status. Allowed values are: ${ALLOWED_STATUS_VALUES.join(", ")}`);
      error.statusCode = 400;
      throw error;
    }
    const upperStatus = status.trim().toUpperCase();
    if (!ALLOWED_STATUS_VALUES.includes(upperStatus)) {
      const error = new Error(`Invalid status. Allowed values are: ${ALLOWED_STATUS_VALUES.join(", ")}`);
      error.statusCode = 400;
      throw error;
    }
    normalizedStatus = upperStatus;
  }

  // 8. Validate optional numeric fields
  let normalizedDurationSecs = null;
  if (durationSecs !== undefined && durationSecs !== null && durationSecs !== "") {
    const num = Number(durationSecs);
    if (!Number.isInteger(num) || num < 0) {
      const error = new Error("durationSecs must be a non-negative integer");
      error.statusCode = 400;
      throw error;
    }
    normalizedDurationSecs = num;
  }

  let normalizedPageCount = null;
  if (pageCount !== undefined && pageCount !== null && pageCount !== "") {
    const num = Number(pageCount);
    if (!Number.isInteger(num) || num < 1) {
      const error = new Error("pageCount must be a positive integer (at least 1)");
      error.statusCode = 400;
      throw error;
    }
    normalizedPageCount = num;
  }

  let normalizedVersion = 1;
  if (version !== undefined && version !== null && version !== "") {
    const num = Number(version);
    if (!Number.isInteger(num) || num < 1) {
      const error = new Error("version must be a positive integer (at least 1)");
      error.statusCode = 400;
      throw error;
    }
    normalizedVersion = num;
  }

  // 9. Validate optional deadlineAt
  let normalizedDeadlineAt = null;
  if (deadlineAt !== undefined && deadlineAt !== null && deadlineAt !== "") {
    const parsedDate = new Date(deadlineAt);
    if (isNaN(parsedDate.getTime())) {
      const error = new Error("deadlineAt must be a valid date");
      error.statusCode = 400;
      throw error;
    }
    normalizedDeadlineAt = parsedDate;
  }

  // 10. Verify Module and Batch existence in DB
  const [moduleRecord, batchRecord] = await Promise.all([
    materialRepository.getModuleById(numericModuleId),
    materialRepository.getBatchById(numericBatchId),
  ]);

  if (!moduleRecord) {
    const error = new Error("Module not found");
    error.statusCode = 404;
    throw error;
  }

  if (!batchRecord) {
    const error = new Error("Batch not found");
    error.statusCode = 404;
    throw error;
  }

  // 11. Cross-relation validation: Module and Batch must belong to the same Course
  if (moduleRecord.courseId !== batchRecord.courseId) {
    const error = new Error("Module and Batch belong to different courses and cannot be linked");
    error.statusCode = 400;
    throw error;
  }

  // 12. Handle Material Type & File Upload / URL Logic
  let finalFileUrl = null;
  let uploadedKey = null;

  if (upperMaterialType === "LINK") {
    if (!fileUrl || typeof fileUrl !== "string" || fileUrl.trim().length === 0) {
      const error = new Error("A valid URL (fileUrl) is required for LINK material");
      error.statusCode = 400;
      throw error;
    }
    const trimmedUrl = fileUrl.trim();
    if (!/^https?:\/\/.+/i.test(trimmedUrl)) {
      const error = new Error("fileUrl must be a valid HTTP/HTTPS URL");
      error.statusCode = 400;
      throw error;
    }
    finalFileUrl = trimmedUrl;
  } else {
    // PDF, VIDEO, DOCUMENT requires binary file
    if (!file || !file.buffer) {
      const error = new Error(`File is required for ${upperMaterialType} material`);
      error.statusCode = 400;
      throw error;
    }

    // Validate MIME type
    if (upperMaterialType === "PDF") {
      if (file.mimetype !== "application/pdf") {
        const error = new Error("Invalid file format for PDF material. Expected application/pdf");
        error.statusCode = 400;
        throw error;
      }
    } else if (upperMaterialType === "VIDEO") {
      if (!file.mimetype.startsWith("video/")) {
        const error = new Error("Invalid file format for VIDEO material. Expected video/*");
        error.statusCode = 400;
        throw error;
      }
    } else if (upperMaterialType === "DOCUMENT") {
      if (!ALLOWED_DOCUMENT_MIMES.includes(file.mimetype)) {
        const error = new Error("Invalid file format for DOCUMENT material");
        error.statusCode = 400;
        throw error;
      }
    }

    // Upload to Cloudflare R2
    const uploadResult = await storageService.uploadFile({
      buffer: file.buffer,
      originalname: file.originalname,
      mimetype: file.mimetype,
      folder: "materials",
    });

    finalFileUrl = uploadResult.fileUrl;
    uploadedKey = uploadResult.key;
  }

  // 13. Persist in database (with R2 cleanup on failure)
  try {
    const materialPayload = {
      moduleId: numericModuleId,
      batchId: numericBatchId,
      materialType: upperMaterialType,
      title: normalizedTitle,
      fileUrl: finalFileUrl,
      durationSecs: normalizedDurationSecs,
      pageCount: normalizedPageCount,
      version: normalizedVersion,
      visibility: normalizedVisibility,
      deadlineAt: normalizedDeadlineAt,
      uploadedBy: numericUploaderId,
      status: normalizedStatus,
    };

    return await materialRepository.createMaterial(materialPayload);
  } catch (dbError) {
    // If database insertion fails and we uploaded an R2 file, clean it up
    if (uploadedKey) {
      await storageService.deleteFile(uploadedKey);
    }
    throw dbError;
  }
}

module.exports = {
  createMaterial,
  ALLOWED_MATERIAL_TYPES,
  ALLOWED_VISIBILITY_VALUES,
  ALLOWED_STATUS_VALUES,
  ALLOWED_DOCUMENT_MIMES,
};

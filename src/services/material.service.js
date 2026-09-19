const materialRepository = require("../repositories/material.repository");
const storageService = require("./storage.service");

const ALLOWED_MATERIAL_TYPES = ["PDF", "LINK", "DOCUMENT"];
const VIDEO_DISALLOWED_MESSAGE = "Video materials must be managed via the Recordings module";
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
  if (upperMaterialType === "VIDEO") {
    const error = new Error(VIDEO_DISALLOWED_MESSAGE);
    error.statusCode = 400;
    throw error;
  }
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

const ALLOWED_SORT_FIELDS = [
  "uploadedAt",
  "title",
  "deadlineAt",
  "version",
  "materialType",
];
const ALLOWED_SORT_ORDERS = ["asc", "desc"];

/**
 * Retrieve materials matching query filters and sorting (LMS-MAT-03)
 * @param {object} queryParams
 * @returns {Promise<Array<object>>}
 */
async function getMaterials(queryParams = {}) {
  const {
    page,
    limit,
    search,
    moduleId,
    batchId,
    materialType,
    visibility,
    status,
    uploadedBy,
    uploadedFrom,
    uploadedTo,
    deadlineFrom,
    deadlineTo,
    sortBy,
    sortOrder,
  } = queryParams;

  // Validate pagination parameters
  let normalizedPage = 1;
  if (page !== undefined && page !== null) {
    if (typeof page !== "number" && typeof page !== "string") {
      const error = new Error("Invalid page parameter. Must be a positive integer");
      error.statusCode = 400;
      throw error;
    }
    if (typeof page === "string" && page.trim() === "") {
      const error = new Error("Invalid page parameter. Must be a positive integer");
      error.statusCode = 400;
      throw error;
    }
    const num = Number(page);
    if (!Number.isInteger(num) || num <= 0) {
      const error = new Error("Invalid page parameter. Must be a positive integer");
      error.statusCode = 400;
      throw error;
    }
    normalizedPage = num;
  }

  let normalizedLimit = 20;
  if (limit !== undefined && limit !== null) {
    if (typeof limit !== "number" && typeof limit !== "string") {
      const error = new Error("Invalid limit parameter. Must be a positive integer");
      error.statusCode = 400;
      throw error;
    }
    if (typeof limit === "string" && limit.trim() === "") {
      const error = new Error("Invalid limit parameter. Must be a positive integer");
      error.statusCode = 400;
      throw error;
    }
    const num = Number(limit);
    if (!Number.isInteger(num) || num <= 0) {
      const error = new Error("Invalid limit parameter. Must be a positive integer");
      error.statusCode = 400;
      throw error;
    }
    if (num > 100) {
      const error = new Error("Invalid limit parameter. Maximum allowed limit is 100");
      error.statusCode = 400;
      throw error;
    }
    normalizedLimit = num;
  }

  const where = {};

  // 1. Search by title (case-insensitive)
  if (search !== undefined && search !== null && search !== "") {
    if (typeof search !== "string") {
      const error = new Error("search query must be a string");
      error.statusCode = 400;
      throw error;
    }
    const trimmedSearch = search.trim();
    if (trimmedSearch.length > 0) {
      where.title = {
        contains: trimmedSearch,
        mode: "insensitive",
      };
    }
  }

  // 2. Filter by moduleId
  if (moduleId !== undefined && moduleId !== null && moduleId !== "") {
    const num = Number(moduleId);
    if (!Number.isInteger(num) || num <= 0) {
      const error = new Error("Invalid moduleId. Must be a positive integer");
      error.statusCode = 400;
      throw error;
    }
    where.moduleId = num;
  }

  // 3. Filter by batchId
  if (batchId !== undefined && batchId !== null && batchId !== "") {
    const num = Number(batchId);
    if (!Number.isInteger(num) || num <= 0) {
      const error = new Error("Invalid batchId. Must be a positive integer");
      error.statusCode = 400;
      throw error;
    }
    where.batchId = num;
  }

  // 4. Filter by materialType
  if (materialType !== undefined && materialType !== null && materialType !== "") {
    if (typeof materialType !== "string") {
      const error = new Error(`Invalid material type filter. Allowed values are: ${ALLOWED_MATERIAL_TYPES.join(", ")}`);
      error.statusCode = 400;
      throw error;
    }
    const upperType = materialType.trim().toUpperCase();
    if (upperType === "VIDEO") {
      const error = new Error(VIDEO_DISALLOWED_MESSAGE);
      error.statusCode = 400;
      throw error;
    }
    if (!ALLOWED_MATERIAL_TYPES.includes(upperType)) {
      const error = new Error(`Invalid material type filter. Allowed values are: ${ALLOWED_MATERIAL_TYPES.join(", ")}`);
      error.statusCode = 400;
      throw error;
    }
    where.materialType = upperType;
  } else {
    // When no materialType filter is supplied, return only PDF, DOCUMENT, LINK (never VIDEO)
    where.materialType = {
      in: ALLOWED_MATERIAL_TYPES,
    };
  }

  // 5. Filter by visibility
  if (visibility !== undefined && visibility !== null && visibility !== "") {
    if (typeof visibility !== "string") {
      const error = new Error(`Invalid visibility filter. Allowed values are: ${ALLOWED_VISIBILITY_VALUES.join(", ")}`);
      error.statusCode = 400;
      throw error;
    }
    const upperVis = visibility.trim().toUpperCase();
    if (!ALLOWED_VISIBILITY_VALUES.includes(upperVis)) {
      const error = new Error(`Invalid visibility filter. Allowed values are: ${ALLOWED_VISIBILITY_VALUES.join(", ")}`);
      error.statusCode = 400;
      throw error;
    }
    where.visibility = upperVis;
  }

  // 6. Filter by status
  if (status !== undefined && status !== null && status !== "") {
    if (typeof status !== "string") {
      const error = new Error(`Invalid status filter. Allowed values are: ${ALLOWED_STATUS_VALUES.join(", ")}`);
      error.statusCode = 400;
      throw error;
    }
    const upperStatus = status.trim().toUpperCase();
    if (!ALLOWED_STATUS_VALUES.includes(upperStatus)) {
      const error = new Error(`Invalid status filter. Allowed values are: ${ALLOWED_STATUS_VALUES.join(", ")}`);
      error.statusCode = 400;
      throw error;
    }
    where.status = upperStatus;
  }

  // 7. Filter by uploadedBy
  if (uploadedBy !== undefined && uploadedBy !== null && uploadedBy !== "") {
    const num = Number(uploadedBy);
    if (!Number.isInteger(num) || num <= 0) {
      const error = new Error("Invalid uploadedBy. Must be a positive integer");
      error.statusCode = 400;
      throw error;
    }
    where.uploadedBy = num;
  }

  // 8. Filter by uploaded date range
  if (
    (uploadedFrom !== undefined && uploadedFrom !== null && uploadedFrom !== "") ||
    (uploadedTo !== undefined && uploadedTo !== null && uploadedTo !== "")
  ) {
    const dateFilter = {};
    if (uploadedFrom !== undefined && uploadedFrom !== null && uploadedFrom !== "") {
      const fromDate = new Date(uploadedFrom);
      if (isNaN(fromDate.getTime())) {
        const error = new Error("uploadedFrom must be a valid date");
        error.statusCode = 400;
        throw error;
      }
      dateFilter.gte = fromDate;
    }
    if (uploadedTo !== undefined && uploadedTo !== null && uploadedTo !== "") {
      const toDate = new Date(uploadedTo);
      if (isNaN(toDate.getTime())) {
        const error = new Error("uploadedTo must be a valid date");
        error.statusCode = 400;
        throw error;
      }
      dateFilter.lte = toDate;
    }
    if (dateFilter.gte && dateFilter.lte && dateFilter.gte > dateFilter.lte) {
      const error = new Error("uploadedFrom cannot be after uploadedTo");
      error.statusCode = 400;
      throw error;
    }
    where.uploadedAt = dateFilter;
  }

  // 9. Filter by deadline date range
  if (
    (deadlineFrom !== undefined && deadlineFrom !== null && deadlineFrom !== "") ||
    (deadlineTo !== undefined && deadlineTo !== null && deadlineTo !== "")
  ) {
    const deadlineFilter = {};
    if (deadlineFrom !== undefined && deadlineFrom !== null && deadlineFrom !== "") {
      const fromDate = new Date(deadlineFrom);
      if (isNaN(fromDate.getTime())) {
        const error = new Error("deadlineFrom must be a valid date");
        error.statusCode = 400;
        throw error;
      }
      deadlineFilter.gte = fromDate;
    }
    if (deadlineTo !== undefined && deadlineTo !== null && deadlineTo !== "") {
      const toDate = new Date(deadlineTo);
      if (isNaN(toDate.getTime())) {
        const error = new Error("deadlineTo must be a valid date");
        error.statusCode = 400;
        throw error;
      }
      deadlineFilter.lte = toDate;
    }
    if (deadlineFilter.gte && deadlineFilter.lte && deadlineFilter.gte > deadlineFilter.lte) {
      const error = new Error("deadlineFrom cannot be after deadlineTo");
      error.statusCode = 400;
      throw error;
    }
    where.deadlineAt = deadlineFilter;
  }

  // 10. Sorting
  let normalizedSortBy = "uploadedAt";
  if (sortBy !== undefined && sortBy !== null && sortBy !== "") {
    if (!ALLOWED_SORT_FIELDS.includes(sortBy)) {
      const error = new Error(`Invalid sortBy parameter. Allowed values are: ${ALLOWED_SORT_FIELDS.join(", ")}`);
      error.statusCode = 400;
      throw error;
    }
    normalizedSortBy = sortBy;
  }

  let normalizedSortOrder = "desc";
  if (sortOrder !== undefined && sortOrder !== null && sortOrder !== "") {
    const lowerOrder = sortOrder.toLowerCase();
    if (!ALLOWED_SORT_ORDERS.includes(lowerOrder)) {
      const error = new Error(`Invalid sortOrder parameter. Allowed values are: ${ALLOWED_SORT_ORDERS.join(", ")}`);
      error.statusCode = 400;
      throw error;
    }
    normalizedSortOrder = lowerOrder;
  }

  const orderBy = {
    [normalizedSortBy]: normalizedSortOrder,
  };

  const skip = (normalizedPage - 1) * normalizedLimit;
  const take = normalizedLimit;

  const { total, materials } = await materialRepository.getMaterials({
    where,
    orderBy,
    skip,
    take,
  });

  const totalPages = Math.ceil(total / normalizedLimit) || 0;

  return {
    materials,
    pagination: {
      page: normalizedPage,
      limit: normalizedLimit,
      total,
      totalPages,
    },
  };
}

/**
 * Retrieve a single material by ID (LMS-MAT-03)
 * @param {string|number} materialIdParam
 * @returns {Promise<object>}
 */
async function getMaterialById(materialIdParam) {
  if (
    materialIdParam === undefined ||
    materialIdParam === null ||
    materialIdParam === "" ||
    !Number.isInteger(Number(materialIdParam)) ||
    Number(materialIdParam) <= 0
  ) {
    const error = new Error("Invalid material ID. Must be a positive integer");
    error.statusCode = 400;
    throw error;
  }

  const numericMaterialId = Number(materialIdParam);
  const material = await materialRepository.getMaterialById(numericMaterialId);

  if (!material) {
    const error = new Error("Material not found");
    error.statusCode = 404;
    throw error;
  }

  if (material.materialType === "VIDEO") {
    const error = new Error(VIDEO_DISALLOWED_MESSAGE);
    error.statusCode = 400;
    throw error;
  }

  return material;
}

/**
 * Retrieve material file/URL for download (LMS-MAT-03)
 * @param {string|number} materialIdParam
 * @returns {Promise<object>}
 */
async function getMaterialForDownload(materialIdParam) {
  if (
    materialIdParam === undefined ||
    materialIdParam === null ||
    materialIdParam === "" ||
    !Number.isInteger(Number(materialIdParam)) ||
    Number(materialIdParam) <= 0
  ) {
    const error = new Error("Invalid material ID. Must be a positive integer");
    error.statusCode = 400;
    throw error;
  }

  const numericMaterialId = Number(materialIdParam);
  const material = await materialRepository.getMaterialById(numericMaterialId);

  if (!material) {
    const error = new Error("Material not found");
    error.statusCode = 404;
    throw error;
  }

  if (material.materialType === "VIDEO") {
    const error = new Error(VIDEO_DISALLOWED_MESSAGE);
    error.statusCode = 400;
    throw error;
  }

  if (!material.fileUrl || typeof material.fileUrl !== "string" || material.fileUrl.trim().length === 0) {
    const error = new Error("Material does not have an associated file or URL");
    error.statusCode = 400;
    throw error;
  }

  return material;
}

/**
 * Update an existing LectureMaterial (LMS-MAT-04)
 * @param {string|number} materialIdParam
 * @param {object} updateData
 * @param {Express.Multer.File} [replacementFile]
 * @returns {Promise<object>}
 */
async function updateMaterial(materialIdParam, updateData = {}, replacementFile = null) {
  // 1. Validate materialIdParam
  if (
    materialIdParam === undefined ||
    materialIdParam === null ||
    materialIdParam === "" ||
    !Number.isInteger(Number(materialIdParam)) ||
    Number(materialIdParam) <= 0
  ) {
    const error = new Error("Invalid material ID. Must be a positive integer");
    error.statusCode = 400;
    throw error;
  }
  const numericMaterialId = Number(materialIdParam);

  // 2. Retrieve existing material
  const existingMaterial = await materialRepository.getMaterialById(numericMaterialId);
  if (!existingMaterial) {
    const error = new Error("Material not found");
    error.statusCode = 404;
    throw error;
  }

  if (existingMaterial.materialType === "VIDEO") {
    const error = new Error(VIDEO_DISALLOWED_MESSAGE);
    error.statusCode = 400;
    throw error;
  }

  if (!updateData || typeof updateData !== "object") {
    const error = new Error("Invalid request body");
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
  } = updateData;

  const dataToUpdate = {};

  // 3. Validate title if provided
  if (title !== undefined) {
    if (title === null || typeof title !== "string" || title.trim().length === 0) {
      const error = new Error("Title cannot be empty");
      error.statusCode = 400;
      throw error;
    }
    dataToUpdate.title = title.trim();
  }

  // 4. Validate materialType if provided
  let effectiveMaterialType = existingMaterial.materialType;
  if (materialType !== undefined && materialType !== null && materialType !== "") {
    if (typeof materialType !== "string") {
      const error = new Error(`Invalid material type. Allowed values are: ${ALLOWED_MATERIAL_TYPES.join(", ")}`);
      error.statusCode = 400;
      throw error;
    }
    const upperType = materialType.trim().toUpperCase();
    if (upperType === "VIDEO") {
      const error = new Error(VIDEO_DISALLOWED_MESSAGE);
      error.statusCode = 400;
      throw error;
    }
    if (!ALLOWED_MATERIAL_TYPES.includes(upperType)) {
      const error = new Error(`Invalid material type. Allowed values are: ${ALLOWED_MATERIAL_TYPES.join(", ")}`);
      error.statusCode = 400;
      throw error;
    }
    dataToUpdate.materialType = upperType;
    effectiveMaterialType = upperType;
  }

  // 5. Validate visibility if provided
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
    dataToUpdate.visibility = upperVis;
  }

  // 6. Validate status if provided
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
    dataToUpdate.status = upperStatus;
  }

  // 7. Validate numeric fields if provided
  if (durationSecs !== undefined) {
    if (durationSecs === null || durationSecs === "") {
      dataToUpdate.durationSecs = null;
    } else {
      const num = Number(durationSecs);
      if (!Number.isInteger(num) || num < 0) {
        const error = new Error("durationSecs must be a non-negative integer");
        error.statusCode = 400;
        throw error;
      }
      dataToUpdate.durationSecs = num;
    }
  }

  if (pageCount !== undefined) {
    if (pageCount === null || pageCount === "") {
      dataToUpdate.pageCount = null;
    } else {
      const num = Number(pageCount);
      if (!Number.isInteger(num) || num < 1) {
        const error = new Error("pageCount must be a positive integer (at least 1)");
        error.statusCode = 400;
        throw error;
      }
      dataToUpdate.pageCount = num;
    }
  }

  if (version !== undefined) {
    if (version === null || version === "") {
      dataToUpdate.version = 1;
    } else {
      const num = Number(version);
      if (!Number.isInteger(num) || num < 1) {
        const error = new Error("version must be a positive integer (at least 1)");
        error.statusCode = 400;
        throw error;
      }
      dataToUpdate.version = num;
    }
  }

  // 8. Validate deadlineAt if provided
  if (deadlineAt !== undefined) {
    if (deadlineAt === null || deadlineAt === "") {
      dataToUpdate.deadlineAt = null;
    } else {
      const parsedDate = new Date(deadlineAt);
      if (isNaN(parsedDate.getTime())) {
        const error = new Error("deadlineAt must be a valid date");
        error.statusCode = 400;
        throw error;
      }
      dataToUpdate.deadlineAt = parsedDate;
    }
  }

  // 9. Effective Module and Batch validation
  let effectiveModuleId = existingMaterial.moduleId;
  let effectiveBatchId = existingMaterial.batchId;

  if (moduleId !== undefined && moduleId !== null && moduleId !== "") {
    const num = Number(moduleId);
    if (!Number.isInteger(num) || num <= 0) {
      const error = new Error("Invalid moduleId. Must be a positive integer");
      error.statusCode = 400;
      throw error;
    }
    dataToUpdate.moduleId = num;
    effectiveModuleId = num;
  }

  if (batchId !== undefined && batchId !== null && batchId !== "") {
    const num = Number(batchId);
    if (!Number.isInteger(num) || num <= 0) {
      const error = new Error("Invalid batchId. Must be a positive integer");
      error.statusCode = 400;
      throw error;
    }
    dataToUpdate.batchId = num;
    effectiveBatchId = num;
  }

  if (dataToUpdate.moduleId !== undefined || dataToUpdate.batchId !== undefined) {
    const [moduleRecord, batchRecord] = await Promise.all([
      materialRepository.getModuleById(effectiveModuleId),
      materialRepository.getBatchById(effectiveBatchId),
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

    if (moduleRecord.courseId !== batchRecord.courseId) {
      const error = new Error("Module and Batch belong to different courses and cannot be linked");
      error.statusCode = 400;
      throw error;
    }
  }

  // 10. Handle Material Type & File Upload / URL Logic
  let newUploadedKey = null;
  let finalFileUrl = undefined;

  if (effectiveMaterialType === "LINK") {
    if (replacementFile) {
      const error = new Error("File upload is not supported for LINK material");
      error.statusCode = 400;
      throw error;
    }

    if (fileUrl !== undefined) {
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
      dataToUpdate.fileUrl = finalFileUrl;
    } else if (existingMaterial.materialType !== "LINK") {
      // Converting from binary to LINK requires a fileUrl
      const error = new Error("A valid URL (fileUrl) is required when converting to LINK material");
      error.statusCode = 400;
      throw error;
    }
  } else {
    // PDF, VIDEO, DOCUMENT
    if (replacementFile && replacementFile.buffer) {
      // Validate MIME type
      if (effectiveMaterialType === "PDF") {
        if (replacementFile.mimetype !== "application/pdf") {
          const error = new Error("Invalid file format for PDF material. Expected application/pdf");
          error.statusCode = 400;
          throw error;
        }
      } else if (effectiveMaterialType === "DOCUMENT") {
        if (!ALLOWED_DOCUMENT_MIMES.includes(replacementFile.mimetype)) {
          const error = new Error("Invalid file format for DOCUMENT material");
          error.statusCode = 400;
          throw error;
        }
      }

      // Upload NEW file to Cloudflare R2
      const uploadResult = await storageService.uploadFile({
        buffer: replacementFile.buffer,
        originalname: replacementFile.originalname,
        mimetype: replacementFile.mimetype,
        folder: "materials",
      });

      newUploadedKey = uploadResult.key;
      finalFileUrl = uploadResult.fileUrl;
      dataToUpdate.fileUrl = finalFileUrl;
    } else {
      // No replacement file supplied
      if (existingMaterial.materialType === "LINK") {
        // Converting from LINK to binary requires a file
        const error = new Error(`File is required when converting material type to ${effectiveMaterialType}`);
        error.statusCode = 400;
        throw error;
      }

      if (
        updateData.materialType !== undefined &&
        updateData.materialType.trim().toUpperCase() !== existingMaterial.materialType
      ) {
        // Changing between binary types requires a new file
        const error = new Error(`File is required when converting material type to ${effectiveMaterialType}`);
        error.statusCode = 400;
        throw error;
      }
    }
  }

  // 11. Perform Database Update & Coordinate Cleanup/Rollback
  try {
    const updatedRecord = await materialRepository.updateMaterial(numericMaterialId, dataToUpdate);

    // If new binary file uploaded and DB succeeded, delete old R2 object
    if (newUploadedKey && existingMaterial.fileUrl) {
      const oldKey = storageService.extractKeyFromUrl(existingMaterial.fileUrl);
      if (oldKey && oldKey !== newUploadedKey) {
        await storageService.deleteFile(oldKey);
      }
    }

    // If converted from binary to LINK and DB succeeded, delete old R2 object
    if (
      effectiveMaterialType === "LINK" &&
      existingMaterial.materialType !== "LINK" &&
      existingMaterial.fileUrl
    ) {
      const oldKey = storageService.extractKeyFromUrl(existingMaterial.fileUrl);
      if (oldKey) {
        await storageService.deleteFile(oldKey);
      }
    }

    return updatedRecord;
  } catch (dbError) {
    // If DB update failed and we uploaded a new file to R2, rollback by deleting new file
    if (newUploadedKey) {
      await storageService.deleteFile(newUploadedKey);
    }
    throw dbError;
  }
}

/**
 * Delete a material record from database and Cloudflare R2 (LMS-MAT-05)
 * @param {string|number} materialIdParam
 * @returns {Promise<object>}
 */
async function deleteMaterial(materialIdParam) {
  // 1. Validate materialIdParam
  if (
    materialIdParam === undefined ||
    materialIdParam === null ||
    materialIdParam === "" ||
    !Number.isInteger(Number(materialIdParam)) ||
    Number(materialIdParam) <= 0
  ) {
    const error = new Error("Invalid material ID. Must be a positive integer");
    error.statusCode = 400;
    throw error;
  }
  const numericMaterialId = Number(materialIdParam);

  // 2. Fetch material with dependency counts
  const materialWithCounts = await materialRepository.getMaterialWithDependencyCounts(numericMaterialId);
  if (!materialWithCounts) {
    const error = new Error("Material not found");
    error.statusCode = 404;
    throw error;
  }

  if (materialWithCounts.materialType === "VIDEO") {
    const error = new Error(VIDEO_DISALLOWED_MESSAGE);
    error.statusCode = 400;
    throw error;
  }

  // 3. Relational integrity check: check materialProgress dependencies
  if (materialWithCounts._count && materialWithCounts._count.materialProgress > 0) {
    const error = new Error(
      `Cannot delete material: dependent student progress records exist (${materialWithCounts._count.materialProgress} record(s)). Please remove or archive them first.`
    );
    error.statusCode = 409;
    throw error;
  }

  // 4. Determine if an R2 object should be deleted after DB delete
  let r2KeyToDelete = null;
  if (materialWithCounts.materialType !== "LINK" && materialWithCounts.fileUrl) {
    r2KeyToDelete = storageService.extractKeyFromUrl(materialWithCounts.fileUrl);
  }

  // 5. Delete database record
  const deletedMaterial = await materialRepository.deleteMaterial(numericMaterialId);

  // 6. Delete managed R2 storage object only after successful database deletion
  if (r2KeyToDelete) {
    await storageService.deleteFile(r2KeyToDelete);
  }

  return deletedMaterial;
}

module.exports = {
  createMaterial,
  getMaterials,
  getMaterialById,
  getMaterialForDownload,
  updateMaterial,
  deleteMaterial,
  ALLOWED_MATERIAL_TYPES,
  VIDEO_DISALLOWED_MESSAGE,
  ALLOWED_VISIBILITY_VALUES,
  ALLOWED_STATUS_VALUES,
  ALLOWED_DOCUMENT_MIMES,
  ALLOWED_SORT_FIELDS,
  ALLOWED_SORT_ORDERS,
};

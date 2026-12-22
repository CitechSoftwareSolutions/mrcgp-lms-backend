const prisma = require("../config/db");
const { parseVimeoVideoId, fetchVimeoDetails } = require("../utils/vimeo");
const { BadRequestError, NotFoundError } = require("../utils/errors");
const storageService = require("../services/storage.service");

const INVALID_VIMEO_MESSAGE =
  "That is not a valid Vimeo link. Paste the video's link from Vimeo, e.g. https://vimeo.com/123456789";

const RECORDING_INCLUDE = {
  module: { include: { course: true } },
  batch: true,
  uploader: { select: { userId: true, fullName: true } },
};

function positiveInt(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function isBlank(value) {
  return value === undefined || value === null || String(value).trim() === "";
}

/** "1h 15m" / "45m" / null when the length is not known (it is never guessed) */
function durationLabel(seconds) {
  if (!seconds || seconds <= 0) return null;
  const totalMins = Math.max(1, Math.round(seconds / 60));
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours === 0) return `${mins}m`;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

function formatRecording(m) {
  return {
    material_id: m.materialId,
    title: m.title,
    description: m.description,
    file_url: m.fileUrl,
    file_name: m.fileName || null,
    file_size_bytes: m.fileSizeBytes || null,
    mime_type: m.mimeType || null,
    vimeo_video_id: m.vimeoVideoId,
    thumbnail_url: m.thumbnailUrl,
    duration_secs: m.durationSecs,
    duration_label: durationLabel(m.durationSecs),
    version: m.version || 1,
    visibility: m.visibility,
    deadline_at: m.deadlineAt,
    status: m.status,
    uploaded_at: m.uploadedAt,
    module_id: m.moduleId,
    module_name: m.module?.moduleName,
    course_id: m.module?.courseId,
    course_name: m.module?.course?.courseName,
    batch_id: m.batchId,
    batch_name: m.batch?.batchName,
    uploaded_by_name: m.uploader?.fullName,
  };
}

function handleError(res, error, logLabel, fallbackMessage) {
  if (error.statusCode) {
    return res.status(error.statusCode).json({ success: false, message: error.message });
  }
  console.error(`${logLabel} error:`, error);
  return res.status(500).json({ success: false, message: fallbackMessage });
}

/** A date-only deadline ("2026-10-01") lasts through the end of that day */
function parseDeadline(value) {
  if (value === null || value === "") return null;
  const text = String(value).trim();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(`${text}T23:59:59.999Z`) : new Date(text);
  if (Number.isNaN(date.getTime())) throw new BadRequestError("Access deadline is not a valid date");
  return date;
}

function parseVisibility(value) {
  const upper = String(value).trim().toUpperCase();
  if (upper !== "VISIBLE" && upper !== "HIDDEN") throw new BadRequestError("Visibility must be VISIBLE or HIDDEN");
  return upper;
}

function parseDuration(value) {
  if (value === null || value === "") return null;
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) throw new BadRequestError("Duration must be a positive number of seconds");
  return Math.round(seconds);
}

function parseThumbnail(value) {
  if (value === null) return null;
  const text = String(value).trim();
  if (!text) return null;
  if (!/^https?:\/\/\S+$/i.test(text)) throw new BadRequestError("Thumbnail must be a web address starting with http:// or https://");
  return text;
}

/** The batch and module must exist, and the module must belong to the batch's course */
/**
 * The module a recording goes in, and its batch when one is given. A
 * recording may be added before its batch is known: with no batch it stays
 * hidden from students until one is assigned.
 */
async function resolveBatchAndModule(batchId, moduleId) {
  const [batch, moduleRow] = await Promise.all([
    batchId ? prisma.batch.findUnique({ where: { batchId } }) : Promise.resolve(null),
    prisma.module.findUnique({ where: { moduleId } }),
  ]);
  if (batchId && !batch) throw new NotFoundError("Batch not found");
  if (!moduleRow) throw new NotFoundError("Module not found");
  if (batch && moduleRow.courseId !== batch.courseId) {
    throw new BadRequestError("The selected module does not belong to the selected batch's course");
  }
  if (moduleRow.contentType === "MATERIALS") {
    throw new BadRequestError(
      "This module is for materials only. Choose a Recordings module, or change its type to Both."
    );
  }
  return { batch, module: moduleRow };
}

/**
 * GET /api/recordings
 * Fetch paginated recordings with filters
 */
async function listRecordings(req, res) {
  try {
    const { search, course_id, module_id, batch_id, status, page = 1, limit = 10 } = req.query;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 10));
    const skip = (pageNum - 1) * limitNum;

    const where = { materialType: "VIDEO" };

    if (search && search.trim() !== "") {
      where.title = { contains: search.trim(), mode: "insensitive" };
    }
    if (positiveInt(batch_id)) {
      where.batchId = positiveInt(batch_id);
    }
    if (positiveInt(course_id)) {
      where.module = { courseId: positiveInt(course_id) };
    }
    if (positiveInt(module_id)) {
      // A main module brings its sub-modules' recordings along
      where.AND = [...(where.AND || []), { OR: [{ moduleId: positiveInt(module_id) }, { module: { parentModuleId: positiveInt(module_id) } }] }];
    }
    if (status && status.trim() !== "") {
      const upperStatus = status.toUpperCase();
      if (upperStatus === "ACTIVE") {
        where.status = "ACTIVE";
      } else if (upperStatus === "ARCHIVED" || upperStatus === "INACTIVE") {
        where.status = "INACTIVE";
      } else if (upperStatus === "VISIBLE") {
        where.visibility = "VISIBLE";
      } else if (upperStatus === "HIDDEN") {
        where.visibility = "HIDDEN";
      }
    }

    const all = { materialType: "VIDEO" };
    const [totalCount, materials, total, active, visible, hidden] = await Promise.all([
      prisma.lectureMaterial.count({ where }),
      prisma.lectureMaterial.findMany({
        where,
        skip,
        take: limitNum,
        // Inside one module, in the order they were given; otherwise newest first
        orderBy: { uploadedAt: positiveInt(module_id) ? "asc" : "desc" },
        include: RECORDING_INCLUDE,
      }),
      prisma.lectureMaterial.count({ where: all }),
      prisma.lectureMaterial.count({ where: { ...all, status: "ACTIVE" } }),
      prisma.lectureMaterial.count({ where: { ...all, visibility: "VISIBLE" } }),
      prisma.lectureMaterial.count({ where: { ...all, visibility: "HIDDEN" } }),
    ]);

    return res.json({
      success: true,
      data: {
        recordings: materials.map(formatRecording),
        pagination: {
          total: totalCount,
          page: pageNum,
          limit: limitNum,
          total_pages: Math.ceil(totalCount / limitNum) || 1,
        },
        // Counts across every recording (not just the filtered page), for the page header
        summary: { total, active, visible, hidden },
      },
    });
  } catch (error) {
    return handleError(res, error, "listRecordings", "Failed to fetch recordings");
  }
}

/**
 * GET /api/recordings/:id
 * Get single recording details
 */
async function getRecordingById(req, res) {
  try {
    const materialId = positiveInt(req.params.id);
    if (!materialId) {
      return res.status(400).json({ success: false, message: "Invalid recording ID" });
    }

    const material = await prisma.lectureMaterial.findFirst({
      where: { materialId, materialType: "VIDEO" },
      include: RECORDING_INCLUDE,
    });
    if (!material) {
      return res.status(404).json({ success: false, message: "Recording not found" });
    }

    const formatted = formatRecording(material);
    if (material.fileUrl) {
      const key = storageService.extractKeyFromUrl(material.fileUrl);
      if (key) {
        try {
          formatted.file_url = await storageService.getSignedDownloadUrl({
            key,
            inline: true,
            expiresIn: 7200, // 2 hours valid preview URL
          });
        } catch (e) {
          console.warn("Could not generate signed playback URL for recording:", e.message);
        }
      }
    }

    return res.json({ success: true, data: formatted });
  } catch (error) {
    return handleError(res, error, "getRecordingById", "Failed to fetch recording");
  }
}

/**
 * POST /api/recordings
 * Create a recording. Supports video file upload directly to Cloudflare R2 (up to 250MB)
 * OR a Vimeo link.
 */
async function createRecording(req, res) {
  try {
    const {
      title,
      batch_id,
      module_id,
      description,
      vimeo_video_id,
      thumbnail_url,
      duration_secs,
      visibility,
      deadline_at,
    } = req.body;

    if (isBlank(title)) throw new BadRequestError("Title is required");

    let fileUrl = null;
    let fileName = null;
    let fileSizeBytes = null;
    let mimeType = null;
    let vimeoVideoId = null;

    if (req.file) {
      // Validate file size (max 250MB)
      if (req.file.size > 250 * 1024 * 1024) {
        throw new BadRequestError("Video file size exceeds the 250MB limit. Each video must be 250MB or less.");
      }

      // Upload directly to Cloudflare R2
      const uploadResult = await storageService.uploadFile({
        buffer: req.file.buffer,
        originalname: req.file.originalname,
        mimetype: req.file.mimetype || "video/mp4",
        folder: "recordings",
      });

      fileUrl = uploadResult.fileUrl;
      fileName = req.file.originalname;
      fileSizeBytes = req.file.size;
      mimeType = req.file.mimetype;
    } else if (!isBlank(vimeo_video_id)) {
      vimeoVideoId = parseVimeoVideoId(vimeo_video_id);
      if (!vimeoVideoId) throw new BadRequestError(INVALID_VIMEO_MESSAGE);
    } else {
      throw new BadRequestError("Please upload a video file (up to 250MB) or provide a Vimeo link");
    }

    // The batch is optional: it can be assigned later
    const batchId = isBlank(batch_id) ? null : positiveInt(batch_id);
    if (!isBlank(batch_id) && !batchId) throw new BadRequestError("Batch is invalid");
    const moduleId = positiveInt(module_id);
    if (!moduleId) throw new BadRequestError("Module is required");
    await resolveBatchAndModule(batchId, moduleId);

    const created = await prisma.lectureMaterial.create({
      data: {
        title: String(title).trim(),
        description: isBlank(description) ? null : String(description).trim(),
        batchId,
        moduleId,
        materialType: "VIDEO",
        fileUrl,
        fileName,
        fileSizeBytes,
        mimeType,
        vimeoVideoId,
        thumbnailUrl: isBlank(thumbnail_url) ? null : parseThumbnail(thumbnail_url),
        durationSecs: isBlank(duration_secs) ? null : parseDuration(duration_secs),
        version: 1,
        visibility: isBlank(visibility) ? "VISIBLE" : parseVisibility(visibility),
        deadlineAt: isBlank(deadline_at) ? null : parseDeadline(deadline_at),
        uploadedBy: req.user.userId,
        status: "ACTIVE",
      },
      include: RECORDING_INCLUDE,
    });

    return res.status(201).json({
      success: true,
      message: "Recording added successfully",
      data: formatRecording(created),
    });
  } catch (error) {
    return handleError(res, error, "createRecording", "Failed to add recording");
  }
}

/**
 * PUT /api/recordings/:id
 * Update an existing recording (supports uploading a replacement video file or updating Vimeo link)
 */
async function updateRecording(req, res) {
  try {
    const materialId = positiveInt(req.params.id);
    if (!materialId) {
      return res.status(400).json({ success: false, message: "Invalid recording ID" });
    }

    const {
      title,
      batch_id,
      module_id,
      description,
      vimeo_video_id,
      thumbnail_url,
      duration_secs,
      visibility,
      deadline_at,
      status,
      version,
    } = req.body;

    const existing = await prisma.lectureMaterial.findFirst({ where: { materialId, materialType: "VIDEO" } });
    if (!existing) {
      return res.status(404).json({ success: false, message: "Recording not found" });
    }

    const data = {};
    if (title !== undefined) {
      if (isBlank(title)) throw new BadRequestError("Title cannot be empty");
      data.title = String(title).trim();
    }
    if (description !== undefined) data.description = isBlank(description) ? null : String(description).trim();

    if (batch_id !== undefined || module_id !== undefined) {
      // An empty batch takes the recording off its batch (hidden from students until reassigned)
      const batchId =
        batch_id === undefined ? existing.batchId : isBlank(batch_id) ? null : positiveInt(batch_id);
      if (batch_id !== undefined && !isBlank(batch_id) && !batchId) throw new BadRequestError("Batch is invalid");
      const moduleId = module_id !== undefined ? positiveInt(module_id) : existing.moduleId;
      if (!moduleId) throw new BadRequestError("Module is invalid");
      await resolveBatchAndModule(batchId, moduleId);
      data.batchId = batchId;
      data.moduleId = moduleId;
    }

    if (req.file) {
      // Validate file size (max 250MB)
      if (req.file.size > 250 * 1024 * 1024) {
        throw new BadRequestError("Video file size exceeds the 250MB limit. Each video must be 250MB or less.");
      }

      // Delete old file from R2 if present
      if (existing.fileUrl) {
        const oldKey = storageService.extractKeyFromUrl(existing.fileUrl);
        if (oldKey) {
          await storageService.deleteFile(oldKey);
        }
      }

      const uploadResult = await storageService.uploadFile({
        buffer: req.file.buffer,
        originalname: req.file.originalname,
        mimetype: req.file.mimetype || "video/mp4",
        folder: "recordings",
      });

      data.fileUrl = uploadResult.fileUrl;
      data.fileName = req.file.originalname;
      data.fileSizeBytes = req.file.size;
      data.mimeType = req.file.mimetype;
      data.vimeoVideoId = null; // video file replaces any Vimeo link
    } else if (vimeo_video_id !== undefined && !isBlank(vimeo_video_id)) {
      const vimeoVideoId = parseVimeoVideoId(vimeo_video_id);
      if (!vimeoVideoId) {
        throw new BadRequestError(INVALID_VIMEO_MESSAGE);
      }
      // Delete old file from R2 if present
      if (existing.fileUrl) {
        const oldKey = storageService.extractKeyFromUrl(existing.fileUrl);
        if (oldKey) {
          await storageService.deleteFile(oldKey);
        }
      }
      data.vimeoVideoId = vimeoVideoId;
      data.fileUrl = null;
      data.fileName = null;
      data.fileSizeBytes = null;
      data.mimeType = null;
    }

    if (thumbnail_url !== undefined) data.thumbnailUrl = parseThumbnail(thumbnail_url === "" ? null : thumbnail_url);
    if (duration_secs !== undefined) data.durationSecs = parseDuration(duration_secs);
    if (visibility !== undefined) data.visibility = parseVisibility(visibility);
    if (deadline_at !== undefined) data.deadlineAt = parseDeadline(deadline_at);
    if (status !== undefined) {
      const upper = String(status).trim().toUpperCase();
      if (!["ACTIVE", "INACTIVE", "ARCHIVED"].includes(upper)) throw new BadRequestError("Status must be ACTIVE or INACTIVE");
      data.status = upper === "ACTIVE" ? "ACTIVE" : "INACTIVE";
    }
    if (version !== undefined) {
      const versionNumber = positiveInt(version);
      if (!versionNumber) throw new BadRequestError("Version must be a positive whole number");
      data.version = versionNumber;
    }

    const updated = await prisma.lectureMaterial.update({
      where: { materialId },
      data,
      include: RECORDING_INCLUDE,
    });

    return res.json({
      success: true,
      message: "Recording updated successfully",
      data: formatRecording(updated),
    });
  } catch (error) {
    return handleError(res, error, "updateRecording", "Failed to update recording");
  }
}

/**
 * DELETE /api/recordings/:id
 * Delete recording and clean up stored R2 video if applicable
 */
async function deleteRecording(req, res) {
  try {
    const materialId = positiveInt(req.params.id);
    if (!materialId) {
      return res.status(400).json({ success: false, message: "Invalid recording ID" });
    }

    const existing = await prisma.lectureMaterial.findFirst({ where: { materialId, materialType: "VIDEO" } });
    if (!existing) {
      return res.status(404).json({ success: false, message: "Recording not found" });
    }

    // Clean up R2 video file if exists
    if (existing.fileUrl) {
      const key = storageService.extractKeyFromUrl(existing.fileUrl);
      if (key) {
        await storageService.deleteFile(key);
      }
    }

    await prisma.lectureMaterial.delete({ where: { materialId } });

    return res.json({
      success: true,
      message: "Recording deleted successfully",
    });
  } catch (error) {
    return handleError(res, error, "deleteRecording", "Failed to delete recording");
  }
}

/**
 * GET /api/recordings/overview
 * Every course with its modules (in module order, any status) and how many
 * recordings each module holds, for the course → module → recordings screens.
 */
async function getRecordingOverview(req, res) {
  try {
    const [courses, counts] = await Promise.all([
      prisma.course.findMany({
        select: {
          courseId: true,
          courseName: true,
          coverImageKey: true,
          modules: {
            // Only modules that hold recordings
            where: { contentType: { in: ["RECORDINGS", "BOTH"] } },
            select: { moduleId: true, parentModuleId: true, moduleName: true, moduleOrder: true, status: true },
            orderBy: [{ moduleOrder: "asc" }, { moduleId: "asc" }],
          },
        },
        orderBy: { courseName: "asc" },
      }),
      prisma.lectureMaterial.groupBy({
        by: ["moduleId", "visibility", "status"],
        where: { materialType: "VIDEO" },
        _count: { _all: true },
      }),
    ]);

    const byModule = new Map();
    for (const row of counts) {
      const entry = byModule.get(row.moduleId) || { total: 0, hidden: 0 };
      entry.total += row._count._all;
      if (row.visibility === "HIDDEN" || row.status === "INACTIVE") entry.hidden += row._count._all;
      byModule.set(row.moduleId, entry);
    }

    const data = courses.map((course) => {
      const modules = course.modules.map((m) => ({
        module_id: m.moduleId,
        parent_module_id: m.parentModuleId ?? null,
        module_name: m.moduleName,
        module_order: m.moduleOrder,
        status: m.status,
        recording_count: byModule.get(m.moduleId)?.total || 0,
        hidden_count: byModule.get(m.moduleId)?.hidden || 0,
      }));
      return {
        course_id: course.courseId,
        course_name: course.courseName,
        cover_image_key: course.coverImageKey,
        recording_count: modules.reduce((sum, m) => sum + m.recording_count, 0),
        modules,
      };
    });

    return res.json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "getRecordingOverview", "Failed to load the recordings overview");
  }
}

/**
 * GET /api/recordings/vimeo-details?link=... (admin)
 * The title, description, thumbnail and length Vimeo publishes for a pasted link, asked on behalf of the
 * LMS site so it works whatever the admin's browser sends.
 */
async function getVimeoDetails(req, res) {
  try {
    const link = typeof req.query.link === "string" ? req.query.link : "";
    if (!parseVimeoVideoId(link)) throw new BadRequestError(INVALID_VIMEO_MESSAGE);
    const siteUrl = String(process.env.FRONTEND_URL || "").split(",")[0].trim();
    const details = await fetchVimeoDetails(link, siteUrl);
    let site = null;
    try {
      site = new URL(siteUrl).host;
    } catch {
      site = null;
    }
    return res.json({
      success: true,
      data: {
        found: details.found,
        embed_allowed: details.embedAllowed,
        site,
        title: details.title,
        description: details.description,
        thumbnail_url: details.thumbnailUrl,
        duration_secs: details.durationSecs,
      },
    });
  } catch (error) {
    return handleError(res, error, "getVimeoDetails", "Failed to read the video details from Vimeo");
  }
}

module.exports = {
  getVimeoDetails,
  getRecordingOverview,
  listRecordings,
  getRecordingById,
  createRecording,
  updateRecording,
  deleteRecording,
};

const prisma = require("../config/db");

/**
 * GET /api/recordings
 * Fetch paginated recordings with filters
 */
async function listRecordings(req, res) {
  try {
    const {
      search,
      course_id,
      batch_id,
      status,
      page = 1,
      limit = 10,
    } = req.query;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, parseInt(limit, 10) || 10);
    const skip = (pageNum - 1) * limitNum;

    // Build filter clause
    const where = {
      materialType: "VIDEO",
    };

    if (search && search.trim() !== "") {
      where.title = {
        contains: search.trim(),
        mode: "insensitive",
      };
    }

    if (batch_id && !isNaN(Number(batch_id))) {
      where.batchId = Number(batch_id);
    }

    if (course_id && !isNaN(Number(course_id))) {
      where.module = {
        courseId: Number(course_id),
      };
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

    const [totalCount, materials] = await Promise.all([
      prisma.lectureMaterial.count({ where }),
      prisma.lectureMaterial.findMany({
        where,
        skip,
        take: limitNum,
        orderBy: { uploadedAt: "desc" },
        include: {
          module: {
            include: {
              course: true,
            },
          },
          batch: true,
          uploader: {
            select: {
              userId: true,
              fullName: true,
              email: true,
            },
          },
        },
      }),
    ]);

    const formattedRecordings = materials.map((m) => {
      const durationMins = m.durationSecs ? Math.round(m.durationSecs / 60) : 45;
      const durationHours = Math.floor(durationMins / 60);
      const remMins = durationMins % 60;
      let durationLabel = `${durationMins}m`;
      if (durationHours > 0) {
        durationLabel = remMins > 0 ? `${durationHours}h ${remMins}m` : `${durationHours}h`;
      }

      return {
        material_id: m.materialId,
        title: m.title,
        description: m.description,
        file_url: m.fileUrl,
        thumbnail_url: m.thumbnailUrl,
        duration_secs: m.durationSecs,
        duration_label: durationLabel,
        version: m.version || 1,
        visibility: m.visibility,
        deadline_at: m.deadlineAt,
        status: m.status,
        uploaded_at: m.uploadedAt,
        module_id: m.moduleId,
        module_name: m.module ? m.module.moduleName : "General Module",
        course_id: m.module?.course ? m.module.course.courseId : null,
        course_name: m.module?.course ? m.module.course.courseName : "General Course",
        batch_id: m.batchId,
        batch_name: m.batch ? m.batch.batchName : "General Batch",
        uploaded_by_name: m.uploader ? m.uploader.fullName : "Admin",
      };
    });

    return res.json({
      success: true,
      data: {
        recordings: formattedRecordings,
        pagination: {
          total: totalCount,
          page: pageNum,
          limit: limitNum,
          total_pages: Math.ceil(totalCount / limitNum) || 1,
        },
      },
    });
  } catch (error) {
    console.error("listRecordings error:", error);
    return res.status(500).json({
      success: false,
      data: null,
      message: "Failed to fetch recordings",
    });
  }
}

/**
 * GET /api/recordings/:id
 * Get single recording details
 */
async function getRecordingById(req, res) {
  try {
    const materialId = Number(req.params.id);
    if (isNaN(materialId)) {
      return res.status(400).json({ success: false, message: "Invalid recording ID" });
    }

    const material = await prisma.lectureMaterial.findUnique({
      where: { materialId },
      include: {
        module: {
          include: {
            course: true,
          },
        },
        batch: true,
        uploader: {
          select: {
            userId: true,
            fullName: true,
          },
        },
      },
    });

    if (!material) {
      return res.status(404).json({ success: false, message: "Recording not found" });
    }

    const durationMins = material.durationSecs ? Math.round(material.durationSecs / 60) : 45;
    const durationHours = Math.floor(durationMins / 60);
    const remMins = durationMins % 60;
    let durationLabel = `${durationMins}m`;
    if (durationHours > 0) {
      durationLabel = remMins > 0 ? `${durationHours}h ${remMins}m` : `${durationHours}h`;
    }

    return res.json({
      success: true,
      data: {
        material_id: material.materialId,
        title: material.title,
        description: material.description,
        file_url: material.fileUrl,
        thumbnail_url: material.thumbnailUrl,
        duration_secs: material.durationSecs,
        duration_label: durationLabel,
        version: material.version || 1,
        visibility: material.visibility,
        deadline_at: material.deadlineAt,
        status: material.status,
        uploaded_at: material.uploadedAt,
        module_id: material.moduleId,
        module_name: material.module ? material.module.moduleName : "",
        course_id: material.module?.course ? material.module.course.courseId : null,
        course_name: material.module?.course ? material.module.course.courseName : "",
        batch_id: material.batchId,
        batch_name: material.batch ? material.batch.batchName : "",
        uploaded_by_name: material.uploader ? material.uploader.fullName : "Dr. Sarah Jenkins",
      },
    });
  } catch (error) {
    console.error("getRecordingById error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch recording" });
  }
}

/**
 * POST /api/recordings
 * Create/Upload a new recording
 */
async function createRecording(req, res) {
  try {
    const {
      title,
      course_id,
      batch_id,
      module_id,
      description,
      file_url,
      thumbnail_url,
      duration_secs,
      visibility = "VISIBLE",
      deadline_at,
      uploaded_by = 1,
    } = req.body;

    if (!title || !title.trim()) {
      return res.status(400).json({ success: false, message: "Title is required" });
    }

    // 1. Validate Batch ID
    let validBatchId = Number(batch_id);
    if (isNaN(validBatchId) || validBatchId <= 0) validBatchId = 1;

    let batchCheck = await prisma.batch.findUnique({ where: { batchId: validBatchId } });
    if (!batchCheck) {
      const firstBatch = await prisma.batch.findFirst();
      if (firstBatch) {
        validBatchId = firstBatch.batchId;
      } else {
        let courseObj = await prisma.course.findFirst();
        if (!courseObj) {
          courseObj = await prisma.course.create({
            data: {
              courseName: 'MRCGP AKT & SCA Complete Exam Prep',
              description: 'Prep course',
              price: 499.99,
              durationWeeks: 12,
              status: 'ACTIVE',
            },
          });
        }
        batchCheck = await prisma.batch.create({
          data: {
            courseId: courseObj.courseId,
            batchName: 'Batch A - Fall 2023',
            capacity: 50,
            accessStatus: 'OPEN',
            status: 'ACTIVE',
          },
        });
        validBatchId = batchCheck.batchId;
      }
    }

    // 2. Validate Module ID
    let validModuleId = Number(module_id);
    if (isNaN(validModuleId) || validModuleId <= 0) validModuleId = 101;

    let moduleCheck = await prisma.module.findUnique({ where: { moduleId: validModuleId } });
    if (!moduleCheck) {
      const firstModule = await prisma.module.findFirst();
      if (firstModule) {
        validModuleId = firstModule.moduleId;
      } else {
        const targetCourseId = batchCheck ? batchCheck.courseId : (course_id ? Number(course_id) : 1);
        moduleCheck = await prisma.module.create({
          data: {
            courseId: targetCourseId,
            moduleName: 'General Clinical Medicine',
            moduleOrder: 1,
            status: 'ACTIVE',
          },
        });
        validModuleId = moduleCheck.moduleId;
      }
    }

    // 3. Validate User ID
    let validUserId = Number(uploaded_by) || 1;
    const userCheck = await prisma.user.findUnique({ where: { userId: validUserId } });
    if (!userCheck) {
      const firstUser = await prisma.user.findFirst();
      if (firstUser) validUserId = firstUser.userId;
    }

    const newMaterial = await prisma.lectureMaterial.create({
      data: {
        title: title.trim(),
        description: description ? description.trim() : null,
        batchId: validBatchId,
        moduleId: validModuleId,
        materialType: "VIDEO",
        fileUrl: file_url || "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4",
        thumbnailUrl: thumbnail_url || "https://lh3.googleusercontent.com/aida-public/AB6AXuAlOTtkEYjKnPgUbjAxi2n8pYhEq4a9TJTVc4dVhjZMmsw6HZcS-wY8c2gSAthjPPFW9MEs2EcOj_3-ZjfUiYXWKMrtSTcsypNDJ87pp-u2BZNYSjPJ74fCcTFJjeKws4ua7n2HA8nTp-gVCXBXML6w2OrkwNzT4yIDsxE3MPWFPeXZ7UKbLLFghpwR_aZn9X-GVD40uFMRYzsZosvEtuS2aO6mHqIESdv5uAWyxsPNRbw7Op7U_ghI",
        durationSecs: duration_secs ? Number(duration_secs) : 2700,
        version: 1,
        visibility: visibility === "HIDDEN" ? "HIDDEN" : "VISIBLE",
        deadlineAt: deadline_at ? new Date(deadline_at) : null,
        uploadedBy: validUserId,
        status: "ACTIVE",
      },
      include: {
        module: { include: { course: true } },
        batch: true,
      },
    });

    return res.status(201).json({
      success: true,
      message: "Recording uploaded successfully",
      data: {
        material_id: newMaterial.materialId,
        title: newMaterial.title,
        status: newMaterial.status,
      },
    });
  } catch (error) {
    console.error("createRecording error:", error);
    return res.status(500).json({ success: false, message: error.message || "Failed to upload recording" });
  }
}

/**
 * PUT /api/recordings/:id
 * Update an existing recording
 */
async function updateRecording(req, res) {
  try {
    const materialId = Number(req.params.id);
    if (isNaN(materialId)) {
      return res.status(400).json({ success: false, message: "Invalid recording ID" });
    }

    const {
      title,
      batch_id,
      module_id,
      description,
      file_url,
      thumbnail_url,
      duration_secs,
      visibility,
      deadline_at,
      status,
      version,
    } = req.body;

    const existing = await prisma.lectureMaterial.findUnique({ where: { materialId } });
    if (!existing) {
      return res.status(404).json({ success: false, message: "Recording not found" });
    }

    const updateData = {};
    if (title !== undefined) updateData.title = title.trim();
    if (description !== undefined) updateData.description = description ? description.trim() : null;
    if (batch_id !== undefined && !isNaN(Number(batch_id))) updateData.batchId = Number(batch_id);
    if (module_id !== undefined && !isNaN(Number(module_id))) updateData.moduleId = Number(module_id);
    if (file_url !== undefined) updateData.fileUrl = file_url;
    if (thumbnail_url !== undefined) updateData.thumbnailUrl = thumbnail_url;
    if (duration_secs !== undefined) updateData.durationSecs = Number(duration_secs);
    if (visibility !== undefined) updateData.visibility = visibility === "HIDDEN" ? "HIDDEN" : "VISIBLE";
    if (deadline_at !== undefined) updateData.deadlineAt = deadline_at ? new Date(deadline_at) : null;
    if (status !== undefined) updateData.status = status === "INACTIVE" || status === "ARCHIVED" ? "INACTIVE" : "ACTIVE";
    if (version !== undefined) updateData.version = Number(version);

    const updated = await prisma.lectureMaterial.update({
      where: { materialId },
      data: updateData,
    });

    return res.json({
      success: true,
      message: "Recording updated successfully",
      data: {
        material_id: updated.materialId,
        title: updated.title,
        status: updated.status,
      },
    });
  } catch (error) {
    console.error("updateRecording error:", error);
    return res.status(500).json({ success: false, message: "Failed to update recording" });
  }
}

/**
 * DELETE /api/recordings/:id
 * Delete recording
 */
async function deleteRecording(req, res) {
  try {
    const materialId = Number(req.params.id);
    if (isNaN(materialId)) {
      return res.status(400).json({ success: false, message: "Invalid recording ID" });
    }

    const existing = await prisma.lectureMaterial.findUnique({ where: { materialId } });
    if (!existing) {
      return res.status(404).json({ success: false, message: "Recording not found" });
    }

    await prisma.lectureMaterial.delete({ where: { materialId } });

    return res.json({
      success: true,
      message: "Recording deleted successfully",
    });
  } catch (error) {
    console.error("deleteRecording error:", error);
    return res.status(500).json({ success: false, message: "Failed to delete recording" });
  }
}

module.exports = {
  listRecordings,
  getRecordingById,
  createRecording,
  updateRecording,
  deleteRecording,
};

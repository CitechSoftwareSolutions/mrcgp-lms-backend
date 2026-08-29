const batchService = require("../services/batch.service");

/**
 * Controller to handle batch creation (LMS-BATCH-01)
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
async function createBatch(req, res, next) {
  try {
    const batch = await batchService.createBatch(req.body);

    return res.status(201).json({
      success: true,
      message: "Batch created successfully",
      data: batch,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    // Handle foreign key constraint error if course does not exist
    if (error.code === "P2003") {
      return res.status(404).json({
        success: false,
        message: "Referenced course not found",
      });
    }

    // Handle potential unique constraint errors (P2002)
    if (error.code === "P2002") {
      return res.status(409).json({
        success: false,
        message: "A batch with conflicting unique attributes already exists",
      });
    }

    console.error("Error creating batch:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
}

module.exports = {
  createBatch,
};

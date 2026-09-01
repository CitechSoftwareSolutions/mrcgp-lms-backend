const materialService = require("../services/material.service");

/**
 * Controller to handle material upload and creation (LMS-MAT-02)
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
async function createMaterial(req, res, next) {
  try {
    const uploaderId = req.user && req.user.userId;

    const material = await materialService.createMaterial(
      req.body,
      req.file,
      uploaderId
    );

    return res.status(201).json({
      success: true,
      message: "Material saved successfully",
      data: material,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    if (error.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({
        success: false,
        message: "File size exceeds allowed limit",
      });
    }

    if (error.code === "P2003") {
      return res.status(404).json({
        success: false,
        message: "Referenced module, batch, or user not found",
      });
    }

    console.error("Error creating material:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
}

module.exports = {
  createMaterial,
};

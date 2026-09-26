const studentMaterialService = require("../services/studentMaterial.service");

/**
 * Translate a thrown service error into a response.
 * @param {Error & {statusCode?: number}} error
 * @param {import("express").Response} res
 * @param {string} context
 */
function respondWithError(error, res, context) {
  if (error.statusCode) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
    });
  }

  console.error(`Error ${context}:`, error);
  return res.status(500).json({
    success: false,
    message: "Internal server error",
  });
}

/**
 * GET /api/students/materials
 * Course materials the signed-in student may open.
 */
async function listMaterials(req, res) {
  try {
    const { materials, courses, weeks, pagination } =
      await studentMaterialService.listMaterials(req);

    return res.status(200).json({
      success: true,
      message: "Materials retrieved successfully",
      data: materials,
      courses,
      weeks,
      pagination,
    });
  } catch (error) {
    return respondWithError(error, res, "retrieving student materials");
  }
}

/**
 * GET /api/students/materials/:materialId
 */
async function getMaterial(req, res) {
  try {
    const material = await studentMaterialService.getMaterial(req);

    return res.status(200).json({
      success: true,
      message: "Material retrieved successfully",
      data: material,
    });
  } catch (error) {
    return respondWithError(error, res, "retrieving student material");
  }
}

/**
 * GET /api/students/materials/:materialId/download
 * Redirects to a short-lived URL once every access rule has passed.
 */
async function downloadMaterial(req, res) {
  try {
    const url = await studentMaterialService.getDownloadUrl(req);
    return res.redirect(302, url);
  } catch (error) {
    return respondWithError(error, res, "downloading student material");
  }
}

/**
 * POST /api/students/materials/:materialId/opened
 * Records that the student opened the material.
 */
async function markOpened(req, res) {
  try {
    await studentMaterialService.markOpened(req);

    return res.status(200).json({
      success: true,
      message: "Material marked as opened",
    });
  } catch (error) {
    return respondWithError(error, res, "marking material as opened");
  }
}

module.exports = {
  listMaterials,
  getMaterial,
  downloadMaterial,
  markOpened,
};

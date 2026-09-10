class AdminController {
  /**
   * GET /api/admin/dashboard
   */
  async getAdminDashboard(req, res) {
    return res.status(200).json({
      success: true,
      message: "Admin dashboard endpoint",
      data: {},
    });
  }
}

module.exports = new AdminController();

const express = require("express");
const { authenticateToken, requireAdmin } = require("../middleware/auth.middleware");
const paymentReminderService = require("../services/paymentReminder.service");

// Mounted at /api/admin/registrations: everyone who registered and has not paid
const router = express.Router();
router.use(authenticateToken, requireAdmin);

// GET /api/admin/registrations/unpaid?type=COURSE|MOCK_EXAM|WORKSHOP&search=&page=&limit=
router.get("/unpaid", async (req, res, next) => {
  try {
    res.status(200).json({ success: true, data: await paymentReminderService.listUnpaid(req.query) });
  } catch (error) {
    next(error);
  }
});

// POST /api/admin/registrations/:type/:id/reminder - email them their payment link
// type: course | mock-exam | workshop
router.post("/:type/:id/reminder", async (req, res, next) => {
  try {
    if (!["course", "mock-exam", "workshop"].includes(req.params.type)) return next();
    const data = await paymentReminderService.sendReminder(req.params.type, req.params.id);
    res.status(200).json({ success: true, message: data.sent ? "Reminder sent" : "Already paid", data });
  } catch (error) {
    next(error);
  }
});

module.exports = router;

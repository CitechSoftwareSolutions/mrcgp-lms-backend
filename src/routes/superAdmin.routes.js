const express = require("express");
const { authenticateToken, requireSuperAdmin } = require("../middleware/auth.middleware");
const lmsChargeService = require("../services/lmsCharge.service");
const staffAccountService = require("../services/staffAccount.service");

// Everything here is for the super admin only: admins and managers get 403.
const router = express.Router();
router.use(authenticateToken, requireSuperAdmin);

const handle = (message, run, status = 200) => async (req, res, next) => {
  try {
    res.status(status).json({ success: true, message, data: await run(req) });
  } catch (error) {
    next(error);
  }
};

// LMS charge: rates, and what it has earned
router.get("/lms-charge", handle("LMS charge settings retrieved", () => lmsChargeService.getSettings()));
router.put("/lms-charge", handle("LMS charge settings saved", (req) => lmsChargeService.saveSettings(req.body, req.user.userId)));
router.get("/exchange-rate", handle("Market exchange rate retrieved", () => lmsChargeService.getMarketRate()));
router.get("/lms-earnings", handle("LMS earnings retrieved", (req) => lmsChargeService.getEarnings(req.query)));
router.put("/lms-earnings/staff/received", handle("LMS charges updated", (req) => lmsChargeService.setManualChargesReceived(req.body)));
router.delete("/lms-earnings/staff/:chargeId", handle("LMS charge cancelled", (req) => lmsChargeService.cancelManualCharge(req.params.chargeId)));

// Admin and manager accounts
router.get("/accounts", handle("Staff accounts retrieved", () => staffAccountService.listAccounts()));
router.post("/accounts", handle("Staff account created", (req) => staffAccountService.createAccount(req.body), 201));
router.patch("/accounts/:userId", handle("Staff account updated", (req) => staffAccountService.updateAccount(req.params.userId, req.body)));
router.post("/accounts/:userId/reset-password", handle("One-time password emailed", (req) => staffAccountService.resetPassword(req.params.userId)));

module.exports = router;

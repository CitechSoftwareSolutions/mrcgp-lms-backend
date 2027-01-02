const express = require("express");
const paymentController = require("../controllers/payment.controller");
const recordedPayments = require("../services/recordedPayment.service");
const { authenticate, authorize } = require("../middleware/auth.middleware");

const router = express.Router();

router.use(authenticate, authorize("ADMIN"));

router.get("/", paymentController.getPayments);

// Static paths must come before "/:id" or they would be read as a payment ID
router.get("/methods", paymentController.getPaymentMethods);
router.get("/summary", paymentController.getPaymentSummary);
// Workshop and mock exam takings, from their own booking tables
router.get("/events", paymentController.getEventRevenue);
router.get("/batch-summary", paymentController.getBatchSummary);
router.get("/overdue", paymentController.getOverdueInstallments);

router.get("/:id", paymentController.getPaymentById);
router.post("/", paymentController.createPayment);
router.post("/enrollments/:enrollmentId/installments", paymentController.setupInstallmentPlan);

// Payment extensions: an admin agrees a later deadline with a student
// PATCH /api/payments/installments/:installmentId/extend   { dueDate | days, note? }
router.patch("/installments/:installmentId/extend", paymentController.extendInstallment);
// POST /api/payments/installments/:installmentId/reminder - email the student to pay it
router.post("/installments/:installmentId/reminder", paymentController.remindInstallment);
// POST /api/payments/students/:studentId/extend-overdue    { dueDate | days, note? }
// Reopens the LMS for a student locked by overdue installments
router.post("/students/:studentId/extend-overdue", paymentController.extendStudentOverdue);

// Course fees the student paid to the institute directly, marked as paid by staff
const handle = (message, run, status = 200) => async (req, res, next) => {
  try {
    res.status(status).json({ status: "success", message, data: await run(req) });
  } catch (error) {
    next(error);
  }
};
// GET  /api/payments/students/:studentId/balances            - what is owed for each course
router.get("/students/:studentId/balances", handle("Balances retrieved", (req) => recordedPayments.getStudentBalances(req.params.studentId)));
// POST /api/payments/enrollments/:enrollmentId/mark-paid     { expectedAmount, paymentMethod, installmentId?, paidOn?, reference? }
router.post("/enrollments/:enrollmentId/mark-paid", handle("Payment recorded", (req) => recordedPayments.markPaid(req.params.enrollmentId, req.body, req.user.userId), 201));
// POST /api/payments/:paymentId/undo                         - only payments recorded above
router.post("/:paymentId/undo", handle("Payment undone", (req) => recordedPayments.undoPayment(req.params.paymentId)));

module.exports = router;

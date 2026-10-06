const express = require("express");
const paymentController = require("../controllers/payment.controller");
const { authenticate, authorize } = require("../middleware/auth.middleware");

const router = express.Router();

router.use(authenticate, authorize("ADMIN"));

router.get("/", paymentController.getPayments);

// Static paths must come before "/:id" or they would be read as a payment ID
router.get("/methods", paymentController.getPaymentMethods);
router.get("/summary", paymentController.getPaymentSummary);
router.get("/batch-summary", paymentController.getBatchSummary);
router.get("/overdue", paymentController.getOverdueInstallments);

router.get("/:id", paymentController.getPaymentById);
router.post("/", paymentController.createPayment);
router.post("/enrollments/:enrollmentId/installments", paymentController.setupInstallmentPlan);

module.exports = router;

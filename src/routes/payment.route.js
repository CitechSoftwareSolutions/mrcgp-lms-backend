const express = require("express");
const paymentController = require("../controllers/payment.controller");

const router = express.Router();

router.get("/", paymentController.getPayments);
router.get("/:id", paymentController.getPaymentById);
router.post("/", paymentController.createPayment);
router.post("/enrollments/:enrollmentId/installments", paymentController.setupInstallmentPlan);

module.exports = router;

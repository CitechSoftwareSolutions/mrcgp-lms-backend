const express = require("express");
const paymentController = require("../controllers/payment.controller");

const router = express.Router();

router.get("/", paymentController.getPayments);
router.get("/:id", paymentController.getPaymentById);
router.post("/", paymentController.createPayment);

module.exports = router;

const paymentService = require("../services/payment.service");

class PaymentController {
  async createPayment(req, res, next) {
    try {
      const result = await paymentService.createPayment(req.body);
      
      return res.status(201).json({
        status: "success",
        message: "Payment created successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  async getPayments(req, res, next) {
    try {
      const result = await paymentService.getPayments(req.query);
      
      return res.status(200).json({
        status: "success",
        data: result.payments,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  }

  async getPaymentById(req, res, next) {
    try {
      const { id } = req.params;
      const result = await paymentService.getPaymentById(id);
      
      return res.status(200).json({
        status: "success",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  async setupInstallmentPlan(req, res, next) {
    try {
      const { enrollmentId } = req.params;
      const { planId, startDate } = req.body;
      const result = await paymentService.setupInstallmentPlan(enrollmentId, planId, startDate);

      return res.status(201).json({
        status: "success",
        message: "Installment plan set up successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new PaymentController();

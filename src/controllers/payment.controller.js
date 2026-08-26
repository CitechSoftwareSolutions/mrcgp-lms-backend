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
}

module.exports = new PaymentController();

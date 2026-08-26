const paymentRepository = require("../repositories/payment.repository");
const { BadRequestError, NotFoundError, ConflictError } = require("../utils/errors");

class PaymentService {
  async createPayment(paymentData) {
    if (!paymentData) {
      throw new BadRequestError("Request body is missing or empty");
    }
    const { enrollmentId, amount, paymentMethod, transactionRef, installmentIds, status, paidAt } = paymentData;

    // 1. Basic validation
    if (!enrollmentId) {
      throw new BadRequestError("Enrollment ID is required");
    }
    if (amount === undefined || amount === null) {
      throw new BadRequestError("Payment amount is required");
    }
    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      throw new BadRequestError("Payment amount must be a positive number");
    }
    if (!paymentMethod) {
      throw new BadRequestError("Payment method is required");
    }
    if (!transactionRef) {
      throw new BadRequestError("Transaction reference is required");
    }

    // 2. Validate enrollment existence
    const enrollment = await paymentRepository.findEnrollmentById(enrollmentId);
    if (!enrollment) {
      throw new NotFoundError(`Enrollment with ID ${enrollmentId} not found`);
    }

    // 3. Verify transactionRef uniqueness
    const existingPayment = await paymentRepository.findPaymentByTransactionRef(transactionRef);
    if (existingPayment) {
      throw new ConflictError(`Payment with transaction reference '${transactionRef}' already exists`);
    }

    let installmentIdsToPay = [];
    let excessAmount = parsedAmount;

    // 4. Handle installment matching
    if (installmentIds !== undefined && installmentIds !== null) {
      if (!Array.isArray(installmentIds)) {
        throw new BadRequestError("installmentIds must be an array of numbers");
      }
      
      if (installmentIds.length > 0) {
        // Fetch specified installments
        const installments = await paymentRepository.findInstallmentsByIds(installmentIds, enrollmentId);
        
        // Check if all specified installments exist and belong to this enrollment
        if (installments.length !== installmentIds.length) {
          throw new BadRequestError("One or more specified installments do not exist or do not belong to this enrollment");
        }

        // Verify installments are unpaid/overdue
        const alreadyPaid = installments.filter(inst => inst.status === "PAID");
        if (alreadyPaid.length > 0) {
          const ids = alreadyPaid.map(i => i.installmentId).join(", ");
          throw new BadRequestError(`Installment(s) [${ids}] have already been paid`);
        }

        installmentIdsToPay = installmentIds.map(id => parseInt(id, 10));
        
        // Calculate total amount due for these installments
        const totalDue = installments.reduce((sum, inst) => sum + parseFloat(inst.amountDue), 0);
        excessAmount = parsedAmount - totalDue;
      }
    } else {
      // Auto-allocation logic: fetch unpaid/overdue installments sorted by installmentNo
      const unpaidInstallments = await paymentRepository.findUnpaidInstallmentsByEnrollment(enrollmentId);
      
      let remaining = parsedAmount;
      for (const inst of unpaidInstallments) {
        const due = parseFloat(inst.amountDue);
        if (remaining >= due) {
          installmentIdsToPay.push(inst.installmentId);
          remaining -= due;
        } else {
          // Break loop as remaining is not enough to cover the next installment
          break;
        }
      }
      excessAmount = remaining;
    }

    // 5. Create payment and update installments
    const { payment, updatedInstallments } = await paymentRepository.createPaymentWithInstallments(
      {
        enrollmentId,
        amount: parsedAmount,
        paymentMethod,
        transactionRef,
        status,
        paidAt,
      },
      installmentIdsToPay
    );

    // 6. Return response data
    return {
      payment: {
        paymentId: payment.paymentId,
        enrollmentId: payment.enrollmentId,
        amount: parseFloat(payment.amount),
        paymentMethod: payment.paymentMethod,
        transactionRef: payment.transactionRef,
        status: payment.status,
        paidAt: payment.paidAt,
      },
      paidInstallments: updatedInstallments.map(inst => ({
        installmentId: inst.installmentId,
        installmentNo: inst.installmentNo,
        amountDue: parseFloat(inst.amountDue),
        dueDate: inst.dueDate,
        status: inst.status,
      })),
      excessAmount: parseFloat(excessAmount.toFixed(2)),
      enrollment: {
        enrollmentId: enrollment.enrollmentId,
        studentId: enrollment.studentId,
        studentName: enrollment.student?.user?.fullName || null,
        studentEmail: enrollment.student?.user?.email || null,
        batchName: enrollment.batch?.batchName || null,
        courseName: enrollment.batch?.course?.courseName || null,
      }
    };
  }
}

module.exports = new PaymentService();

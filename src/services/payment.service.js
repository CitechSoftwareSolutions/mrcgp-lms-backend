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

    // Resolve discount if full payment (single installment)
    const totalInstallmentCount = await paymentRepository.countInstallmentsByEnrollment(enrollmentId);
    let discountOfferId = null;
    let discountAmount = null;

    if (totalInstallmentCount === 1) {
      const installments = await paymentRepository.findInstallmentsByEnrollment(enrollmentId);
      if (installments && installments.length > 0) {
        const installment = installments[0];
        const plan = await paymentRepository.findPaymentPlanById(installment.planId);
        if (plan) {
          const discountService = require("./discount.service");
          const discountResult = await discountService.resolveDiscountsForPayment({
            courseId: enrollment.batch.courseId,
            numInstallments: plan.numInstallments,
            registeredAt: enrollment.enrolledAt,
            paymentAmount: parseFloat(plan.totalAmount),
          });

          if (discountResult) {
            discountOfferId = discountResult.discountOffer.id;
            discountAmount = discountResult.discountAmount;
          }
        }
      }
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
        discountOfferId,
        discountAmount,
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
        discountOfferId: payment.discountOfferId || null,
        discountAmount: payment.discountAmount ? parseFloat(payment.discountAmount) : null,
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

  async getPaymentById(paymentId) {
    const idStr = String(paymentId).trim();
    if (!/^\d+$/.test(idStr)) {
      throw new BadRequestError("Invalid payment ID format. ID must be a positive integer");
    }

    const parsedId = parseInt(idStr, 10);
    if (parsedId <= 0) {
      throw new BadRequestError("Payment ID must be greater than zero");
    }

    const payment = await paymentRepository.findPaymentById(parsedId);
    if (!payment) {
      throw new NotFoundError(`Payment with ID ${paymentId} not found`);
    }

    return {
      paymentId: payment.paymentId,
      enrollmentId: payment.enrollmentId,
      amount: parseFloat(payment.amount),
      paymentMethod: payment.paymentMethod,
      transactionRef: payment.transactionRef,
      status: payment.status,
      paidAt: payment.paidAt,
      discountOfferId: payment.discountOfferId || null,
      discountAmount: payment.discountAmount ? parseFloat(payment.discountAmount) : null,
      enrollment: {
        enrollmentId: payment.enrollment.enrollmentId,
        studentId: payment.enrollment.studentId,
        studentName: payment.enrollment.student?.user?.fullName || null,
        studentEmail: payment.enrollment.student?.user?.email || null,
        studentCode: payment.enrollment.student?.studentCode || null,
        batchName: payment.enrollment.batch?.batchName || null,
        courseName: payment.enrollment.batch?.course?.courseName || null,
      },
      paymentInstallments: payment.paymentInstallments.map(inst => ({
        installmentId: inst.installmentId,
        installmentNo: inst.installmentNo,
        amountDue: parseFloat(inst.amountDue),
        dueDate: inst.dueDate,
        status: inst.status,
      })),
    };
  }

  async getPayments(filters) {
    // Helpers for parameter validation and extraction
    const ensureSingleString = (val, paramName) => {
      if (val === undefined || val === null) return undefined;
      if (Array.isArray(val)) {
        throw new BadRequestError(`Query parameter '${paramName}' must be a single value, not an array`);
      }
      if (typeof val !== 'string' && typeof val !== 'number') {
        throw new BadRequestError(`Query parameter '${paramName}' must be a string or a number`);
      }
      return String(val).trim();
    };

    const ensureInteger = (val, paramName) => {
      const strVal = ensureSingleString(val, paramName);
      if (strVal === undefined) return undefined;
      if (!/^\d+$/.test(strVal)) {
        throw new BadRequestError(`Query parameter '${paramName}' must be a valid positive integer`);
      }
      const parsed = parseInt(strVal, 10);
      if (parsed <= 0) {
        throw new BadRequestError(`Query parameter '${paramName}' must be a positive integer greater than zero`);
      }
      return parsed;
    };

    // Extract and validate pagination
    const pageVal = ensureInteger(filters.page, "page") ?? 1;
    const limitVal = ensureInteger(filters.limit, "limit") ?? 10;

    const skip = (pageVal - 1) * limitVal;
    const take = limitVal;

    // Extract and validate sorting
    const sortByVal = ensureSingleString(filters.sortBy, "sortBy") ?? "paidAt";
    const sortOrderVal = ensureSingleString(filters.sortOrder, "sortOrder") ?? "desc";

    const allowedSortFields = ["paidAt", "amount", "paymentId"];
    if (!allowedSortFields.includes(sortByVal)) {
      throw new BadRequestError(`Invalid sortBy field. Allowed: ${allowedSortFields.join(", ")}`);
    }

    const order = sortOrderVal.toLowerCase();
    if (order !== "asc" && order !== "desc") {
      throw new BadRequestError("sortOrder query parameter must be either 'asc' or 'desc'");
    }
    const orderBy = { [sortByVal]: order };

    // Build the query filter
    const where = {};

    const enrollmentIdVal = ensureInteger(filters.enrollmentId, "enrollmentId");
    if (enrollmentIdVal) {
      where.enrollmentId = enrollmentIdVal;
    }

    const statusVal = ensureSingleString(filters.status, "status");
    if (statusVal) {
      const upperStatus = statusVal.toUpperCase();
      if (!["PENDING", "SUCCESS", "FAILED"].includes(upperStatus)) {
        throw new BadRequestError("Invalid status. Allowed: PENDING, SUCCESS, FAILED");
      }
      where.status = upperStatus;
    }

    const paymentMethodVal = ensureSingleString(filters.paymentMethod, "paymentMethod");
    if (paymentMethodVal) {
      where.paymentMethod = {
        contains: paymentMethodVal,
        mode: "insensitive",
      };
    }

    const transactionRefVal = ensureSingleString(filters.transactionRef, "transactionRef");
    if (transactionRefVal) {
      where.transactionRef = {
        contains: transactionRefVal,
        mode: "insensitive",
      };
    }

    const startDateVal = ensureSingleString(filters.startDate, "startDate");
    const endDateVal = ensureSingleString(filters.endDate, "endDate");
    if (startDateVal || endDateVal) {
      where.paidAt = {};
      if (startDateVal) {
        const start = new Date(startDateVal);
        if (isNaN(start.getTime())) {
          throw new BadRequestError("Invalid startDate format. Use an ISO 8601 format (e.g. YYYY-MM-DD)");
        }
        where.paidAt.gte = start;
      }
      if (endDateVal) {
        const end = new Date(endDateVal);
        if (isNaN(end.getTime())) {
          throw new BadRequestError("Invalid endDate format. Use an ISO 8601 format (e.g. YYYY-MM-DD)");
        }
        where.paidAt.lte = end;
      }
    }

    const enrollmentFilter = {};
    const studentIdVal = ensureInteger(filters.studentId, "studentId");
    if (studentIdVal) {
      enrollmentFilter.studentId = studentIdVal;
    }

    const studentCodeVal = ensureSingleString(filters.studentCode, "studentCode");
    if (studentCodeVal) {
      enrollmentFilter.student = {
        studentCode: {
          contains: studentCodeVal,
          mode: "insensitive",
        },
      };
    }

    const batchIdVal = ensureInteger(filters.batchId, "batchId");
    if (batchIdVal) {
      enrollmentFilter.batchId = batchIdVal;
    }

    const courseIdVal = ensureInteger(filters.courseId, "courseId");
    if (courseIdVal) {
      enrollmentFilter.batch = enrollmentFilter.batch || {};
      enrollmentFilter.batch.courseId = courseIdVal;
    }

    if (Object.keys(enrollmentFilter).length > 0) {
      where.enrollment = enrollmentFilter;
    }

    const { payments, total } = await paymentRepository.findAndCountPayments({
      where,
      skip,
      take,
      orderBy,
    });

    const formattedPayments = payments.map(payment => ({
      paymentId: payment.paymentId,
      enrollmentId: payment.enrollmentId,
      amount: parseFloat(payment.amount),
      paymentMethod: payment.paymentMethod,
      transactionRef: payment.transactionRef,
      status: payment.status,
      paidAt: payment.paidAt,
      discountOfferId: payment.discountOfferId || null,
      discountAmount: payment.discountAmount ? parseFloat(payment.discountAmount) : null,
      enrollment: {
        enrollmentId: payment.enrollment.enrollmentId,
        studentId: payment.enrollment.studentId,
        studentName: payment.enrollment.student?.user?.fullName || null,
        studentEmail: payment.enrollment.student?.user?.email || null,
        studentCode: payment.enrollment.student?.studentCode || null,
        batchName: payment.enrollment.batch?.batchName || null,
        courseName: payment.enrollment.batch?.course?.courseName || null,
      },
    }));

    return {
      payments: formattedPayments,
      pagination: {
        total,
        page: pageVal,
        limit: limitVal,
        totalPages: Math.ceil(total / limitVal),
      },
    };
  }

  async setupInstallmentPlan(enrollmentId, planId, startDate) {
    if (enrollmentId === undefined || enrollmentId === null) {
      throw new BadRequestError("Enrollment ID is required");
    }
    if (planId === undefined || planId === null) {
      throw new BadRequestError("Plan ID is required");
    }

    const enrollmentIdStr = String(enrollmentId).trim();
    if (!/^\d+$/.test(enrollmentIdStr)) {
      throw new BadRequestError("Invalid enrollment ID format. ID must be a positive integer");
    }
    const parsedEnrollmentId = parseInt(enrollmentIdStr, 10);
    if (parsedEnrollmentId <= 0) {
      throw new BadRequestError("Enrollment ID must be greater than zero");
    }

    const planIdStr = String(planId).trim();
    if (!/^\d+$/.test(planIdStr)) {
      throw new BadRequestError("Plan ID must be a positive integer");
    }
    const parsedPlanId = parseInt(planIdStr, 10);
    if (parsedPlanId <= 0) {
      throw new BadRequestError("Plan ID must be greater than zero");
    }

    let parsedStartDate = new Date();
    if (startDate !== undefined && startDate !== null) {
      parsedStartDate = new Date(startDate);
      if (isNaN(parsedStartDate.getTime())) {
        throw new BadRequestError("Invalid startDate format. Use ISO 8601 format (e.g., YYYY-MM-DD)");
      }
    }

    // Verify enrollment existence
    const enrollment = await paymentRepository.findEnrollmentById(parsedEnrollmentId);
    if (!enrollment) {
      throw new NotFoundError(`Enrollment with ID ${parsedEnrollmentId} not found`);
    }

    // Verify plan existence
    const plan = await paymentRepository.findPaymentPlanById(parsedPlanId);
    if (!plan) {
      throw new NotFoundError(`Payment Plan with ID ${parsedPlanId} not found`);
    }

    if (plan.status !== "ACTIVE") {
      throw new BadRequestError("Cannot set up installment plan with an INACTIVE payment plan");
    }

    // Verify course matching
    const enrollmentCourseId = enrollment.batch?.courseId;
    if (plan.courseId !== enrollmentCourseId) {
      throw new BadRequestError(`Payment Plan with ID ${parsedPlanId} belongs to Course ID ${plan.courseId}, but the student is enrolled in Course ID ${enrollmentCourseId}`);
    }

    // Verify no existing installments
    const existingCount = await paymentRepository.countInstallmentsByEnrollment(parsedEnrollmentId);
    if (existingCount > 0) {
      throw new ConflictError(`An installment schedule has already been set up for Enrollment ID ${parsedEnrollmentId}`);
    }

    // Resolve discount
    const discountService = require("./discount.service");
    const discountResult = await discountService.resolveDiscountsForPayment({
      courseId: enrollmentCourseId,
      numInstallments: plan.numInstallments,
      registeredAt: enrollment.enrolledAt,
      paymentAmount: parseFloat(plan.totalAmount),
    });

    let discountAmount = 0;
    if (discountResult) {
      discountAmount = discountResult.discountAmount;
    }

    // Generate installments
    const totalAmount = parseFloat(plan.totalAmount) - discountAmount;
    const numInstallments = plan.numInstallments;
    const installmentsData = [];

    const baseAmount = parseFloat((totalAmount / numInstallments).toFixed(2));
    let accumulated = 0;

    for (let i = 1; i <= numInstallments; i++) {
      let amountDue;
      if (i === numInstallments) {
        amountDue = parseFloat((totalAmount - accumulated).toFixed(2));
      } else {
        amountDue = baseAmount;
        accumulated += baseAmount;
      }

      const dueDate = new Date(parsedStartDate);
      dueDate.setMonth(parsedStartDate.getMonth() + (i - 1));

      installmentsData.push({
        enrollmentId: parsedEnrollmentId,
        planId: parsedPlanId,
        installmentNo: i,
        dueDate,
        amountDue,
        status: "UNPAID",
      });
    }

    await paymentRepository.createInstallments(installmentsData);

    const generated = await paymentRepository.findInstallmentsByEnrollment(parsedEnrollmentId);

    return generated.map(inst => ({
      installmentId: inst.installmentId,
      enrollmentId: inst.enrollmentId,
      planId: inst.planId,
      installmentNo: inst.installmentNo,
      dueDate: inst.dueDate,
      amountDue: parseFloat(inst.amountDue),
      status: inst.status,
    }));
  }
}

module.exports = new PaymentService();

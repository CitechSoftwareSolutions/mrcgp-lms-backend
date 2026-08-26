const prisma = require("../config/db");

class PaymentRepository {
  async findEnrollmentById(enrollmentId) {
    return prisma.enrollment.findUnique({
      where: { enrollmentId: parseInt(enrollmentId, 10) },
      include: {
        student: {
          include: {
            user: {
              select: {
                fullName: true,
                email: true,
              },
            },
          },
        },
        batch: {
          include: {
            course: true,
          },
        },
      },
    });
  }

  async findPaymentByTransactionRef(transactionRef) {
    return prisma.payment.findUnique({
      where: { transactionRef },
    });
  }

  async findInstallmentsByIds(installmentIds, enrollmentId) {
    return prisma.paymentInstallment.findMany({
      where: {
        installmentId: { in: installmentIds.map(id => parseInt(id, 10)) },
        enrollmentId: parseInt(enrollmentId, 10),
      },
    });
  }

  async findUnpaidInstallmentsByEnrollment(enrollmentId) {
    return prisma.paymentInstallment.findMany({
      where: {
        enrollmentId: parseInt(enrollmentId, 10),
        status: { in: ["UNPAID", "OVERDUE"] },
      },
      orderBy: {
        installmentNo: "asc",
      },
    });
  }

  async createPaymentWithInstallments(paymentData, installmentIdsToPay) {
    return prisma.$transaction(async (tx) => {
      // 1. Create the Payment
      const payment = await tx.payment.create({
        data: {
          enrollmentId: parseInt(paymentData.enrollmentId, 10),
          amount: parseFloat(paymentData.amount),
          paymentMethod: paymentData.paymentMethod,
          transactionRef: paymentData.transactionRef,
          status: paymentData.status || "SUCCESS",
          paidAt: paymentData.paidAt ? new Date(paymentData.paidAt) : new Date(),
        },
      });

      let updatedInstallments = [];

      // 2. Update status and link payment to installments
      if (installmentIdsToPay && installmentIdsToPay.length > 0) {
        await tx.paymentInstallment.updateMany({
          where: {
            installmentId: { in: installmentIdsToPay.map(id => parseInt(id, 10)) },
          },
          data: {
            status: "PAID",
            paymentId: payment.paymentId,
          },
        });

        // Retrieve updated installments to return in response
        updatedInstallments = await tx.paymentInstallment.findMany({
          where: {
            installmentId: { in: installmentIdsToPay.map(id => parseInt(id, 10)) },
          },
        });
      }

      return { payment, updatedInstallments };
    });
  }

  async findPaymentById(paymentId) {
    return prisma.payment.findUnique({
      where: { paymentId: parseInt(paymentId, 10) },
      include: {
        enrollment: {
          include: {
            student: {
              include: {
                user: {
                  select: {
                    fullName: true,
                    email: true,
                    phone: true,
                  },
                },
              },
            },
            batch: {
              include: {
                course: true,
              },
            },
          },
        },
        paymentInstallments: true,
      },
    });
  }

  async findAndCountPayments({ where, skip, take, orderBy }) {
    const [payments, total] = await Promise.all([
      prisma.payment.findMany({
        where,
        skip,
        take,
        orderBy,
        include: {
          enrollment: {
            include: {
              student: {
                include: {
                  user: {
                    select: {
                      fullName: true,
                      email: true,
                    },
                  },
                },
              },
              batch: {
                include: {
                  course: true,
                },
              },
            },
          },
        },
      }),
      prisma.payment.count({ where }),
    ]);

    return { payments, total };
  }
}

module.exports = new PaymentRepository();

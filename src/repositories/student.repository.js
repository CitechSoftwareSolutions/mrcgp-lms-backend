const prisma = require("../config/db");

/**
 * Find user by unique email address
 * @param {string} email
 * @returns {Promise<object|null>}
 */
async function findUserByEmail(email) {
  return await prisma.user.findUnique({
    where: { email },
  });
}

/**
 * Find student by unique student code
 * @param {string} studentCode
 * @returns {Promise<object|null>}
 */
async function findStudentByCode(studentCode) {
  return await prisma.student.findUnique({
    where: { studentCode },
  });
}

/**
 * Atomically create User and Student profile records
 * @param {object} params
 * @param {object} params.userData
 * @param {object} params.studentData
 * @param {object} [params.enrollmentData]
 * @param {object} [params.paymentData] plan and installments to bill for the enrollment (needs enrollmentData)
 * @returns {Promise<{user: object, student: object, enrollment: object|null, installmentCount: number}>}
 */
async function createStudentWithUser({ userData, studentData, enrollmentData, paymentData }) {
  return await prisma.$transaction(
    async (tx) => {
      const user = await tx.user.create({
        data: userData,
      });

      const student = await tx.student.create({
        data: {
          ...studentData,
          userId: user.userId,
        },
      });

      let enrollment = null;
      if (enrollmentData && enrollmentData.batchId) {
        enrollment = await tx.enrollment.create({
          data: {
            studentId: student.studentId,
            batchId: Number(enrollmentData.batchId),
            accessStatus: enrollmentData.accessStatus || "OPEN",
            status: enrollmentData.status || "ACTIVE",
          },
        });
      }

      // Saved with the enrollment, so a student is never left half registered
      let installmentCount = 0;
      if (enrollment && paymentData) {
        const planFields = {
          courseId: paymentData.courseId,
          planName: paymentData.planName,
          totalAmount: paymentData.totalAmount,
          numInstallments: paymentData.installments.length,
          status: "ACTIVE",
        };
        // The plan is only a label for a course fee split into N parts (each student's own
        // amounts and dates live on the installments), so identical plans are shared
        const plan =
          (await tx.paymentPlan.findFirst({ where: planFields, orderBy: { planId: "asc" } })) ||
          (await tx.paymentPlan.create({ data: planFields }));

        const created = await tx.paymentInstallment.createMany({
          data: paymentData.installments.map((installment) => ({
            enrollmentId: enrollment.enrollmentId,
            planId: plan.planId,
            installmentNo: installment.installmentNo,
            dueDate: installment.dueDate,
            amountDue: installment.amountDue,
            status: "UNPAID",
          })),
        });
        installmentCount = created.count;
      }

      return { user, student, enrollment, installmentCount };
    },
    { maxWait: 10000, timeout: 20000 }
  );
}

/**
 * Find paginated list of students with filter and search criteria
 * @param {object} params
 * @param {object} params.where
 * @param {number} params.skip
 * @param {number} params.take
 * @param {object} params.orderBy
 * @returns {Promise<Array<object>>}
 */
async function findStudents({ where = {}, skip = 0, take = 10, orderBy = { user: { createdAt: "desc" } } }) {
  return await prisma.student.findMany({
    where,
    skip,
    take,
    orderBy,
    include: {
      user: {
        select: {
          userId: true,
          fullName: true,
          email: true,
          phone: true,
          role: true,
          profileImage: true,
          status: true,
          createdAt: true,
          updatedAt: true,
        },
      },
      enrollments: {
        select: {
          enrollmentId: true,
          batchId: true,
          accessStatus: true,
          status: true,
          enrolledAt: true,
          batch: {
            select: {
              batchId: true,
              batchName: true,
              courseId: true,
              course: {
                select: {
                  courseId: true,
                  courseName: true,
                },
              },
            },
          },
        },
      },
    },
  });
}

/**
 * Count total students matching criteria
 * @param {object} params
 * @param {object} params.where
 * @returns {Promise<number>}
 */
async function countStudents({ where = {} }) {
  return await prisma.student.count({
    where,
  });
}

/**
 * Find single student by studentId with full details
 * @param {number} studentId
 * @returns {Promise<object|null>}
 */
async function findStudentById(studentId) {
  return await prisma.student.findUnique({
    where: { studentId },
    include: {
      user: {
        select: {
          userId: true,
          fullName: true,
          email: true,
          phone: true,
          role: true,
          profileImage: true,
          status: true,
          createdAt: true,
          updatedAt: true,
        },
      },
      enrollments: {
        select: {
          enrollmentId: true,
          batchId: true,
          accessStatus: true,
          status: true,
          enrolledAt: true,
          batch: {
            select: {
              batchId: true,
              batchName: true,
              startDate: true,
              endDate: true,
              capacity: true,
              accessStatus: true,
              status: true,
              courseId: true,
              course: {
                select: {
                  courseId: true,
                  courseName: true,
                  description: true,
                  price: true,
                  durationWeeks: true,
                  status: true,
                },
              },
            },
          },
          payments: {
            select: {
              paymentId: true,
              amount: true,
              paymentMethod: true,
              transactionRef: true,
              status: true,
              paidAt: true,
            },
            orderBy: { paidAt: "desc" },
          },
          paymentInstallments: {
            select: {
              installmentId: true,
              installmentNo: true,
              dueDate: true,
              amountDue: true,
              status: true,
              paymentId: true,
              plan: {
                select: {
                  planId: true,
                  planName: true,
                  totalAmount: true,
                  numInstallments: true,
                },
              },
            },
            orderBy: { installmentNo: "asc" },
          },
        },
      },
      examEligibilities: {
        select: {
          eligibilityId: true,
          examId: true,
          isEligible: true,
          method: true,
          updatedAt: true,
          exam: {
            select: {
              examId: true,
              title: true,
              examType: true,
              passMarks: true,
              totalMarks: true,
            },
          },
        },
      },
    },
  });
}

/**
 * Atomically update User and Student profile records
 * @param {object} params
 * @param {number} params.studentId
 * @param {number} params.userId
 * @param {object} params.userData
 * @param {object} params.studentData
 * @returns {Promise<object>}
 */
async function updateStudent({ studentId, userId, userData, studentData }) {
  return await prisma.$transaction(
    async (tx) => {
      if (userData && Object.keys(userData).length > 0) {
        await tx.user.update({
          where: { userId },
          data: userData,
        });
      }

      if (studentData && Object.keys(studentData).length > 0) {
        await tx.student.update({
          where: { studentId },
          data: studentData,
        });
      }

      return await tx.student.findUnique({
        where: { studentId },
        include: {
          user: {
            select: {
              userId: true,
              fullName: true,
              email: true,
              phone: true,
              role: true,
              profileImage: true,
              status: true,
              createdAt: true,
              updatedAt: true,
            },
          },
          enrollments: {
            select: {
              enrollmentId: true,
              batchId: true,
              accessStatus: true,
              status: true,
              enrolledAt: true,
              batch: {
                select: {
                  batchId: true,
                  batchName: true,
                  courseId: true,
                  course: {
                    select: {
                      courseId: true,
                      courseName: true,
                    },
                  },
                },
              },
            },
          },
        },
      });
    },
    { maxWait: 10000, timeout: 20000 }
  );
}

/**
 * Atomically delete student record and linked user account
 * @param {number} studentId
 * @param {number} userId
 * @returns {Promise<object>}
 */
async function deleteStudentById(studentId, userId) {
  return await prisma.$transaction(
    async (tx) => {
      const deletedStudent = await tx.student.delete({
        where: { studentId },
      });

      if (userId) {
        await tx.user.delete({
          where: { userId },
        });
      }

      return deletedStudent;
    },
    { maxWait: 10000, timeout: 20000 }
  );
}

/**
 * Find batch by batchId including course details and enrollment count
 * @param {number} batchId
 * @returns {Promise<object|null>}
 */
async function findBatchById(batchId) {
  return await prisma.batch.findUnique({
    where: { batchId },
    include: {
      course: {
        select: {
          courseId: true,
          courseName: true,
          price: true,
          status: true,
        },
      },
      _count: {
        select: {
          enrollments: true,
        },
      },
    },
  });
}

/**
 * Count enrollments for a specific batch with optional status filter
 * @param {number} batchId
 * @param {string|Array<string>} [statusFilter]
 * @returns {Promise<number>}
 */
async function countBatchEnrollments(batchId, statusFilter = null) {
  const where = { batchId };
  if (statusFilter) {
    where.status = typeof statusFilter === "string" ? statusFilter : { in: statusFilter };
  }
  return await prisma.enrollment.count({ where });
}

/**
 * Find existing enrollment by studentId and batchId
 * @param {number} studentId
 * @param {number} batchId
 * @returns {Promise<object|null>}
 */
async function findEnrollment(studentId, batchId) {
  return await prisma.enrollment.findUnique({
    where: {
      studentId_batchId: {
        studentId,
        batchId,
      },
    },
    include: {
      student: {
        select: {
          studentId: true,
          studentCode: true,
          user: {
            select: {
              userId: true,
              fullName: true,
              email: true,
              phone: true,
              status: true,
            },
          },
        },
      },
      batch: {
        select: {
          batchId: true,
          batchName: true,
          startDate: true,
          endDate: true,
          capacity: true,
          accessStatus: true,
          status: true,
          courseId: true,
          course: {
            select: {
              courseId: true,
              courseName: true,
              durationWeeks: true,
              status: true,
            },
          },
        },
      },
    },
  });
}

/**
 * Create a new student enrollment into a batch
 * @param {object} params
 * @param {number} params.studentId
 * @param {number} params.batchId
 * @param {string} [params.accessStatus]
 * @param {string} [params.status]
 * @returns {Promise<object>}
 */
async function createEnrollment({ studentId, batchId, accessStatus = "OPEN", status = "ACTIVE" }) {
  return await prisma.enrollment.create({
    data: {
      studentId,
      batchId,
      accessStatus,
      status,
    },
    include: {
      student: {
        select: {
          studentId: true,
          studentCode: true,
          user: {
            select: {
              userId: true,
              fullName: true,
              email: true,
              phone: true,
              status: true,
            },
          },
        },
      },
      batch: {
        select: {
          batchId: true,
          batchName: true,
          startDate: true,
          endDate: true,
          capacity: true,
          accessStatus: true,
          status: true,
          courseId: true,
          course: {
            select: {
              courseId: true,
              courseName: true,
              durationWeeks: true,
              status: true,
            },
          },
        },
      },
    },
  });
}

/**
 * Find multiple students by array of studentIds
 * @param {Array<number>} studentIds
 * @returns {Promise<Array<object>>}
 */
async function findStudentsByIds(studentIds) {
  return await prisma.student.findMany({
    where: {
      studentId: { in: studentIds },
    },
    include: {
      user: {
        select: {
          userId: true,
          fullName: true,
          email: true,
          status: true,
        },
      },
    },
  });
}

/**
 * Atomically create multiple enrollments in a single transaction
 * @param {object} params
 * @param {Array<object>} params.enrollmentsData
 * @returns {Promise<Array<object>>}
 */
async function createBulkEnrollments({ enrollmentsData }) {
  return await prisma.$transaction(
    async (tx) => {
      const createdList = await Promise.all(
        enrollmentsData.map((item) =>
          tx.enrollment.create({
            data: item,
            include: {
              student: {
                select: {
                  studentId: true,
                  studentCode: true,
                  user: {
                    select: {
                      userId: true,
                      fullName: true,
                      email: true,
                    },
                  },
                },
              },
            },
          })
        )
      );
      return createdList;
    },
    { maxWait: 10000, timeout: 20000 }
  );
}

/**
 * Find all batch enrollments for a specific student
 * @param {number} studentId
 * @returns {Promise<Array<object>>}
 */
async function findStudentEnrollments(studentId) {
  return await prisma.enrollment.findMany({
    where: { studentId },
    orderBy: { enrolledAt: "desc" },
    include: {
      batch: {
        select: {
          batchId: true,
          batchName: true,
          startDate: true,
          endDate: true,
          capacity: true,
          accessStatus: true,
          status: true,
          courseId: true,
          course: {
            select: {
              courseId: true,
              courseName: true,
              description: true,
              durationWeeks: true,
              status: true,
            },
          },
        },
      },
    },
  });
}

/**
 * Update an existing student batch enrollment (accessStatus, status)
 * @param {number} studentId
 * @param {number} batchId
 * @param {object} updateData
 * @returns {Promise<object>}
 */
async function updateEnrollment(studentId, batchId, updateData) {
  return await prisma.enrollment.update({
    where: {
      studentId_batchId: {
        studentId,
        batchId,
      },
    },
    data: updateData,
    include: {
      student: {
        select: {
          studentId: true,
          studentCode: true,
          user: {
            select: {
              userId: true,
              fullName: true,
              email: true,
              phone: true,
              status: true,
            },
          },
        },
      },
      batch: {
        select: {
          batchId: true,
          batchName: true,
          startDate: true,
          endDate: true,
          capacity: true,
          accessStatus: true,
          status: true,
          courseId: true,
          course: {
            select: {
              courseId: true,
              courseName: true,
              durationWeeks: true,
              status: true,
            },
          },
        },
      },
    },
  });
}

/**
 * Delete an enrollment record
 * @param {number} studentId
 * @param {number} batchId
 * @returns {Promise<object>}
 */
async function deleteEnrollment(studentId, batchId) {
  return await prisma.enrollment.delete({
    where: {
      studentId_batchId: {
        studentId,
        batchId,
      },
    },
  });
}

/**
 * Transfer student enrollment from one batch to another
 * @param {object} params
 * @param {number} params.studentId
 * @param {number} params.fromBatchId
 * @param {number} params.toBatchId
 * @returns {Promise<object>}
 */
async function transferStudentBatch({ studentId, fromBatchId, toBatchId }) {
  return await prisma.enrollment.update({
    where: {
      studentId_batchId: {
        studentId,
        batchId: fromBatchId,
      },
    },
    data: {
      batchId: toBatchId,
    },
    include: {
      student: {
        select: {
          studentId: true,
          studentCode: true,
          user: {
            select: {
              userId: true,
              fullName: true,
              email: true,
              phone: true,
              status: true,
            },
          },
        },
      },
      batch: {
        select: {
          batchId: true,
          batchName: true,
          startDate: true,
          endDate: true,
          capacity: true,
          accessStatus: true,
          status: true,
          courseId: true,
          course: {
            select: {
              courseId: true,
              courseName: true,
              durationWeeks: true,
              status: true,
            },
          },
        },
      },
    },
  });
}

/**
 * Everything the student dashboard needs, in two rounds of parallel queries
 * (the database is a network hop away, so the number of rounds is what costs).
 * @param {number} studentId
 * @returns {Promise<object|null>}
 */
async function getStudentDashboardData(studentId) {
  const now = new Date();

  const [student, enrollments, quizAttempts, mockAttempts] = await Promise.all([
    prisma.student.findUnique({
      where: { studentId },
      select: {
        studentId: true,
        studentCode: true,
        dob: true,
        address: true,
        user: {
          select: { userId: true, fullName: true, email: true, phone: true, profileImage: true, status: true },
        },
      },
    }),
    prisma.enrollment.findMany({
      where: { studentId, status: { in: ["ACTIVE", "COMPLETED"] } },
      orderBy: { enrolledAt: "desc" },
      select: {
        enrollmentId: true,
        batchId: true,
        accessStatus: true,
        status: true,
        enrolledAt: true,
        batch: {
          select: {
            batchId: true,
            batchName: true,
            batchType: true,
            startDate: true,
            endDate: true,
            course: {
              select: { courseId: true, courseName: true, description: true, durationWeeks: true },
            },
          },
        },
      },
    }),
    prisma.examAttempt.findMany({
      where: { studentId, status: { in: ["SUBMITTED", "GRADED"] } },
      orderBy: { submittedAt: "desc" },
      take: 5,
      select: {
        attemptId: true,
        examId: true,
        score: true,
        status: true,
        startedAt: true,
        submittedAt: true,
        exam: {
          select: {
            title: true,
            examType: true,
            totalMarks: true,
            passMarks: true,
            batch: { select: { course: { select: { courseName: true } } } },
          },
        },
      },
    }),
    prisma.studentMockExamAttempt.findMany({
      where: { status: "submitted", mockExam: { studentId } },
      orderBy: { submittedAt: "desc" },
      take: 5,
      select: {
        id: true,
        score: true,
        totalMarks: true,
        percentage: true,
        isAboveCutoff: true,
        startedAt: true,
        submittedAt: true,
        mockExam: {
          select: {
            examSource: true,
            module: { select: { moduleName: true } },
            course: { select: { courseName: true } },
          },
        },
      },
    }),
  ]);

  if (!student) return null;

  const batchIds = enrollments.map((e) => e.batchId);
  const openBatchIds = enrollments.filter((e) => e.accessStatus === "OPEN").map((e) => e.batchId);

  const [materials, exams] = await Promise.all([
    batchIds.length === 0
      ? []
      : prisma.lectureMaterial.findMany({
          // Recordings are the lessons the portal can track, so they are what progress counts
          where: { batchId: { in: batchIds }, materialType: "VIDEO", status: "ACTIVE", visibility: "VISIBLE" },
          orderBy: [{ module: { moduleOrder: "asc" } }, { uploadedAt: "asc" }],
          select: {
            materialId: true,
            batchId: true,
            moduleId: true,
            title: true,
            durationSecs: true,
            module: { select: { moduleName: true } },
            materialProgress: {
              where: { studentId },
              select: { isCompleted: true, watchedSecs: true, updatedAt: true },
            },
          },
        }),
    openBatchIds.length === 0
      ? []
      : prisma.exam.findMany({
          where: {
            batchId: { in: openBatchIds },
            status: "PUBLISHED",
            examType: { not: "MOCK" },
            endAt: { gte: now },
          },
          orderBy: { startAt: "asc" },
          take: 8,
          select: {
            examId: true,
            title: true,
            examType: true,
            category: true,
            totalMarks: true,
            durationMins: true,
            startAt: true,
            endAt: true,
            batch: { select: { batchName: true, courseId: true, course: { select: { courseName: true } } } },
            module: { select: { moduleName: true } },
            examAttempts: { where: { studentId }, select: { status: true } },
          },
        }),
  ]);

  // Final exams are only open to students who earned them
  let finalEligibleCourseIds = new Set();
  if (exams.some((e) => e.category === "final" || e.examType === "FINAL")) {
    const access = await prisma.finalMockAccess.findMany({
      where: { studentId, isEligible: true },
      select: { courseId: true },
    });
    finalEligibleCourseIds = new Set(access.map((a) => a.courseId));
  }

  return { student, enrollments, materials, exams, quizAttempts, mockAttempts, finalEligibleCourseIds };
}

/**
 * Mark single notification recipient record as read
 * @param {number} userId
 * @param {number} notificationId
 * @returns {Promise<object>}
 */
async function markNotificationAsRead(userId, notificationId) {
  return await prisma.notificationRecipient.updateMany({
    where: {
      userId,
      notificationId: Number(notificationId),
    },
    data: {
      isRead: true,
      readAt: new Date(),
    },
  });
}

/**
 * Mark all notification recipient records as read for a user
 * @param {number} userId
 * @returns {Promise<object>}
 */
async function markAllNotificationsAsRead(userId) {
  return await prisma.notificationRecipient.updateMany({
    where: {
      userId,
      isRead: false,
    },
    data: {
      isRead: true,
      readAt: new Date(),
    },
  });
}

module.exports = {
  findUserByEmail,
  findStudentByCode,
  createStudentWithUser,
  findStudents,
  countStudents,
  findStudentById,
  updateStudent,
  deleteStudentById,
  findBatchById,
  countBatchEnrollments,
  findEnrollment,
  createEnrollment,
  findStudentsByIds,
  createBulkEnrollments,
  findStudentEnrollments,
  updateEnrollment,
  deleteEnrollment,
  transferStudentBatch,
  getStudentDashboardData,
  markNotificationAsRead,
  markAllNotificationsAsRead,
};




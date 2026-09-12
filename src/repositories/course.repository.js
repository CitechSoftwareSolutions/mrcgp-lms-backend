const prisma = require("../config/db");

/**
 * Create a new course record with optional delivery options and payment options in a transaction
 * @param {object} courseData
 * @param {Array<object>} [deliveryOptions]
 * @param {Array<object>} [paymentOptions]
 * @param {object} [initialBatchData]
 * @param {Array<object>} [initialSessions]
 * @param {Array<object>} [initialExams]
 * @returns {Promise<object>}
 */
async function createCourseWithRelations(courseData, deliveryOptions = [], paymentOptions = [], initialBatchData = null, initialSessions = [], initialExams = []) {
  return await prisma.$transaction(async (tx) => {
    // 1. Create course
    const course = await tx.course.create({
      data: courseData,
    });

    // 2. Create delivery options
    if (deliveryOptions && deliveryOptions.length > 0) {
      await tx.courseDeliveryOption.createMany({
        data: deliveryOptions.map((opt) => ({
          courseId: course.courseId,
          mode: opt.mode,
          price: opt.price,
          isActive: opt.isActive !== undefined ? opt.isActive : true,
        })),
      });
    }

    // 3. Create payment options
    if (paymentOptions && paymentOptions.length > 0) {
      await tx.coursePaymentOption.createMany({
        data: paymentOptions.map((opt) => ({
          courseId: course.courseId,
          paymentType: opt.paymentType,
          isEnabled: opt.isEnabled !== undefined ? opt.isEnabled : true,
        })),
      });
    }

    // 4. Optionally create initial batch
    let batch = null;
    if (initialBatchData) {
      batch = await tx.batch.create({
        data: {
          ...initialBatchData,
          courseId: course.courseId,
        },
      });

      // Create initial sessions if provided
      if (initialSessions && initialSessions.length > 0) {
        await tx.courseSession.createMany({
          data: initialSessions.map((s, idx) => ({
            batchId: batch.batchId,
            sessionNumber: s.sessionNumber || idx + 1,
            title: s.title || `Week ${idx + 1} Session`,
            scheduledStartAt: s.scheduledStartAt,
            scheduledEndAt: s.scheduledEndAt,
            timezone: s.timezone || "UTC",
            liveUrl: s.liveUrl || null,
            status: "SCHEDULED",
          })),
        });
      }

      // Create initial exams if provided
      if (initialExams && initialExams.length > 0) {
        for (const exam of initialExams) {
          await tx.exam.create({
            data: {
              batchId: batch.batchId,
              title: exam.title,
              examType: exam.examType,
              startAt: exam.startAt,
              endAt: exam.endAt,
              totalMarks: exam.totalMarks,
              passMarks: exam.passMarks,
              durationMins: exam.durationMins,
              status: exam.status,
              createdBy: exam.createdBy,
            },
          });
        }
      }
    }

    // Retrieve the complete course with relations
    return await tx.course.findUnique({
      where: { courseId: course.courseId },
      include: {
        deliveryOptions: true,
        paymentOptions: true,
        batches: {
          include: {
            courseSessions: {
              orderBy: { sessionNumber: "asc" },
            },
            exams: {
              orderBy: { startAt: "asc" },
            },
          },
        },
      },
    });
  }, {
    maxWait: 15000,
    timeout: 30000,
  });
}

/**
 * Create a simple course record (legacy support)
 * @param {object} courseData
 * @returns {Promise<object>}
 */
async function createCourse(courseData) {
  return await prisma.course.create({
    data: courseData,
    include: {
      deliveryOptions: true,
      paymentOptions: true,
    },
  });
}

/**
 * Retrieve courses matching query filters and ordering
 * @param {object} options
 * @param {object} [options.where]
 * @param {object} [options.orderBy]
 * @returns {Promise<Array<object>>}
 */
async function getCourses({ where = {}, orderBy = { createdAt: "desc" } } = {}) {
  return await prisma.course.findMany({
    where,
    orderBy,
    include: {
      deliveryOptions: true,
      paymentOptions: true,
      batches: {
        select: {
          batchId: true,
          batchName: true,
          batchType: true,
          status: true,
          startDate: true,
          endDate: true,
          capacity: true,
        },
      },
    },
    include: {
      batches: true,
      _count: {
        select: { batches: true },
      },
    },
  });
}

/**
 * Retrieve all courses with optional filtering (alias for getCourses)
 * @param {object} filters
 * @returns {Promise<Array>}
 */
async function getAllCourses(filters = {}) {
  const where = {};
  if (filters.status) where.status = filters.status;
  if (filters.search) {
    where.courseName = { contains: filters.search, mode: "insensitive" };
  }
  return await getCourses({ where });
}

/**
 * Retrieve a single course by its ID with full relations
 * @param {number} courseId
 * @returns {Promise<object|null>}
 */
async function getCourseById(courseId) {
  return await prisma.course.findUnique({
    where: {
      courseId: Number(courseId),
    },
    include: {
      batches: true,
      _count: {
        select: { batches: true },
      },
    },
    include: {
      deliveryOptions: true,
      paymentOptions: true,
      batches: {
        include: {
          courseSessions: {
            orderBy: { sessionNumber: "asc" },
          },
          exams: {
            orderBy: { startAt: "asc" },
          },
        },
      },
      discountOffers: true,
      modules: true,
    },
  });
}

/**
 * Update an existing course record
 * @param {number} courseId
 * @param {object} courseData
 * @param {Array<object>} [deliveryOptions]
 * @param {Array<object>} [paymentOptions]
 * @returns {Promise<object>}
 */
async function updateCourse(courseId, courseData, deliveryOptions = null, paymentOptions = null) {
  return await prisma.$transaction(async (tx) => {
    if (Object.keys(courseData).length > 0) {
      await tx.course.update({
        where: { courseId },
        data: courseData,
      });
    }

    // Update delivery options if specified
    if (deliveryOptions !== null) {
      await tx.courseDeliveryOption.deleteMany({
        where: { courseId },
      });
      if (deliveryOptions.length > 0) {
        await tx.courseDeliveryOption.createMany({
          data: deliveryOptions.map((opt) => ({
            courseId,
            mode: opt.mode,
            price: opt.price,
            isActive: opt.isActive !== undefined ? opt.isActive : true,
          })),
        });
      }
    }

    // Update payment options if specified
    if (paymentOptions !== null) {
      await tx.coursePaymentOption.deleteMany({
        where: { courseId },
      });
      if (paymentOptions.length > 0) {
        await tx.coursePaymentOption.createMany({
          data: paymentOptions.map((opt) => ({
            courseId,
            paymentType: opt.paymentType,
            isEnabled: opt.isEnabled !== undefined ? opt.isEnabled : true,
          })),
        });
      }
    }

    return await tx.course.findUnique({
      where: { courseId },
      include: {
        deliveryOptions: true,
        paymentOptions: true,
        batches: {
          include: {
            courseSessions: {
              orderBy: { sessionNumber: "asc" },
            },
            exams: {
              orderBy: { startAt: "asc" },
            },
          },
        },
      },
    });
  }, {
    maxWait: 15000,
    timeout: 30000,
  });
}

/**
 * Delete a course by ID
 * @param {number} courseId
 * @returns {Promise<object>}
 */
async function deleteCourse(courseId) {
  return await prisma.course.delete({
    where: {
      courseId: Number(courseId),
    },
  });
}

/**
 * Get course with counts of related dependent records
 * @param {number} courseId
 * @returns {Promise<object|null>}
 */
async function getCourseWithDependencyCounts(courseId) {
  return await prisma.course.findUnique({
    where: { courseId: Number(courseId) },
    select: {
      courseId: true,
      courseName: true,
      _count: {
        select: {
          batches: true,
          modules: true,
          questionBank: true,
          paymentPlans: true,
          lecturerAssignments: true,
        },
      },
    },
  });
}

module.exports = {
  createCourse,
  createCourseWithRelations,
  getCourses,
  getAllCourses,
  getCourseById,
  updateCourse,
  deleteCourse,
  getCourseWithDependencyCounts,
};

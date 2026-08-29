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
 * @returns {Promise<{user: object, student: object}>}
 */
async function createStudentWithUser({ userData, studentData }) {
  return await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: userData,
    });

    const student = await tx.student.create({
      data: {
        ...studentData,
        userId: user.userId,
      },
    });

    return { user, student };
  });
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
              courseId: true,
              course: {
                select: {
                  courseId: true,
                  courseName: true,
                  durationWeeks: true,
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
 * Atomically update User and Student profile records
 * @param {object} params
 * @param {number} params.studentId
 * @param {number} params.userId
 * @param {object} params.userData
 * @param {object} params.studentData
 * @returns {Promise<object>}
 */
async function updateStudent({ studentId, userId, userData, studentData }) {
  return await prisma.$transaction(async (tx) => {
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
  });
}

/**
 * Atomically delete student record and linked user account
 * @param {number} studentId
 * @param {number} userId
 * @returns {Promise<object>}
 */
async function deleteStudentById(studentId, userId) {
  return await prisma.$transaction(async (tx) => {
    const deletedStudent = await tx.student.delete({
      where: { studentId },
    });

    if (userId) {
      await tx.user.delete({
        where: { userId },
      });
    }

    return deletedStudent;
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
};

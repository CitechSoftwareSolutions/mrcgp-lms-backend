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

module.exports = {
  findUserByEmail,
  findStudentByCode,
  createStudentWithUser,
};


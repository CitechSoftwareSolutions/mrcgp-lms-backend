const prisma = require("../config/db");

/**
 * Find user by email with linked student/instructor profiles
 * @param {string} email
 * @returns {Promise<object|null>}
 */
async function findUserByEmailWithProfile(email) {
  return await prisma.user.findUnique({
    where: { email },
    include: {
      student: {
        select: {
          studentId: true,
          studentCode: true,
          dob: true,
          address: true,
        },
      },
      instructor: {
        select: {
          instructorId: true,
          bio: true,
          specialization: true,
        },
      },
    },
  });
}

/**
 * Find user by ID with linked student/instructor profiles
 * @param {number} userId
 * @returns {Promise<object|null>}
 */
async function findUserByIdWithProfile(userId) {
  return await prisma.user.findUnique({
    where: { userId },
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
      student: {
        select: {
          studentId: true,
          studentCode: true,
          dob: true,
          address: true,
        },
      },
      instructor: {
        select: {
          instructorId: true,
          bio: true,
          specialization: true,
        },
      },
    },
  });
}

/**
 * Update user password hash
 * @param {number} userId
 * @param {string} passwordHash
 * @returns {Promise<object>}
 */
async function updateUserPassword(userId, passwordHash) {
  return await prisma.user.update({
    where: { userId },
    data: { passwordHash },
  });
}

module.exports = {
  findUserByEmailWithProfile,
  findUserByIdWithProfile,
  updateUserPassword,
};

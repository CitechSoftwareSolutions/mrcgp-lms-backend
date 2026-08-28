const bcrypt = require("bcryptjs");
const authRepository = require("../repositories/auth.repository");
const { createToken } = require("../middleware/auth.middleware");
const { JWT_ACCESS_SECRET, JWT_REFRESH_SECRET } = require("../config/env");

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ACCESS_TOKEN_EXPIRY = 900; // 15 minutes
const REFRESH_TOKEN_EXPIRY = 604800; // 7 days

/**
 * Authenticate user credentials and issue tokens
 * @param {object} inputData
 * @returns {Promise<object>}
 */
async function login(inputData) {
  if (!inputData || typeof inputData !== "object") {
    const error = new Error("Request body is required");
    error.statusCode = 400;
    throw error;
  }

  const { email, password } = inputData;

  // 1. Validate email
  if (!email || typeof email !== "string" || !EMAIL_REGEX.test(email.trim())) {
    const error = new Error("A valid email address is required");
    error.statusCode = 400;
    throw error;
  }
  const normalizedEmail = email.trim().toLowerCase();

  // 2. Validate password
  if (!password || typeof password !== "string" || password.length === 0) {
    const error = new Error("Password is required");
    error.statusCode = 400;
    throw error;
  }

  // 3. Find user
  const user = await authRepository.findUserByEmailWithProfile(normalizedEmail);
  if (!user) {
    const error = new Error("Invalid email or password");
    error.statusCode = 401;
    throw error;
  }

  // 4. Verify password
  const isMatch = await bcrypt.compare(password, user.passwordHash);
  if (!isMatch) {
    const error = new Error("Invalid email or password");
    error.statusCode = 401;
    throw error;
  }

  // 5. Check account status
  if (user.status === "INACTIVE") {
    const error = new Error("Your account is currently inactive. Please contact administration.");
    error.statusCode = 403;
    throw error;
  }

  if (user.status === "PENDING") {
    const error = new Error("Your account is pending verification.");
    error.statusCode = 403;
    throw error;
  }

  // 6. Generate tokens
  const tokenPayload = {
    userId: user.userId,
    email: user.email,
    role: user.role,
    studentId: user.student?.studentId || null,
    instructorId: user.instructor?.instructorId || null,
  };

  const accessToken = createToken(tokenPayload, JWT_ACCESS_SECRET, ACCESS_TOKEN_EXPIRY);
  const refreshToken = createToken(
    { userId: user.userId },
    JWT_REFRESH_SECRET || JWT_ACCESS_SECRET,
    REFRESH_TOKEN_EXPIRY
  );

  return {
    user: {
      userId: user.userId,
      fullName: user.fullName,
      email: user.email,
      phone: user.phone,
      role: user.role,
      status: user.status,
      profileImage: user.profileImage,
      student: user.student || null,
      instructor: user.instructor || null,
    },
    accessToken,
    refreshToken,
  };
}

/**
 * Get current authenticated user details
 * @param {object} requestingUser
 * @returns {Promise<object>}
 */
async function getMe(requestingUser) {
  if (!requestingUser || !requestingUser.userId) {
    const error = new Error("Authentication required");
    error.statusCode = 401;
    throw error;
  }

  const user = await authRepository.findUserByIdWithProfile(requestingUser.userId);
  if (!user) {
    const error = new Error("User not found");
    error.statusCode = 404;
    throw error;
  }

  return user;
}

module.exports = {
  login,
  getMe,
};

const bcrypt = require("bcryptjs");
const authRepository = require("../repositories/auth.repository");
const { generateTokenPair, verifyRefreshToken } = require("../middleware/auth.middleware");

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

  // 6. Generate tokens using pair helper
  const { accessToken, refreshToken } = generateTokenPair(user);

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
 * Refresh access and refresh tokens
 * @param {object} inputData
 * @returns {Promise<object>}
 */
async function refreshToken(inputData) {
  if (!inputData || typeof inputData !== "object" || !inputData.refreshToken) {
    const error = new Error("Refresh token is required");
    error.statusCode = 400;
    throw error;
  }

  const tokenString = String(inputData.refreshToken).trim();
  const decoded = verifyRefreshToken(tokenString);

  if (!decoded || !decoded.userId) {
    const error = new Error("Invalid or expired refresh token");
    error.statusCode = 401;
    throw error;
  }

  const user = await authRepository.findUserByIdWithProfile(decoded.userId);
  if (!user) {
    const error = new Error("User associated with this token not found");
    error.statusCode = 401;
    throw error;
  }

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

  const tokens = generateTokenPair(user);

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
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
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

/**
 * Logout handler (acknowledges session termination)
 * @returns {Promise<object>}
 */
async function logout() {
  return { message: "Logged out successfully" };
}

module.exports = {
  login,
  refreshToken,
  getMe,
  logout,
};

const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const prisma = require("../config/db");
const authRepository = require("../repositories/auth.repository");
const emailService = require("./email.service");
const { JWT_ACCESS_SECRET, FRONTEND_URL } = require("../config/env");
const { generateTokenPair, verifyRefreshToken } = require("../middleware/auth.middleware");
const { isValidEmail, normalizeEmail, isNonEmptyString, isValidJwtFormat } = require("../utils/validation.util");

// In-memory active role session tracker (at most 1 STUDENT session, and 1 session per staff account)
const activeRoleSessions = new Map();

/** Staff are tracked per account, so managers and admins can work at the same time */
const sessionKey = (user) => {
  const role = user.staffRole || user.role;
  return ["SUPER_ADMIN", "ADMIN", "MANAGER"].includes(role) ? `${role}:${user.userId}` : role;
};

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
  if (!isValidEmail(email)) {
    const error = new Error("A valid email address is required");
    error.statusCode = 400;
    throw error;
  }
  const normalizedEmail = normalizeEmail(email);

  // 2. Validate password
  if (!isNonEmptyString(password)) {
    const error = new Error("Password is required and cannot be empty");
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
    const error = new Error("Your access to the LMS portal has been suspended by an administrator. Please contact support.");
    error.statusCode = 403;
    throw error;
  }

  if (user.status === "PENDING") {
    const error = new Error("Your account is pending verification.");
    error.statusCode = 403;
    throw error;
  }

  // A one-time password set by staff never signs anyone in: it only starts the
  // "enter the emailed code and choose a password" step (firstTimePasswordReset)
  if (user.mustChangePassword) {
    const { sent } = await issueOtp(user.email, user);
    if (!sent) {
      const error = new Error("We could not email your verification code. Please try again in a moment.");
      error.statusCode = 502;
      throw error;
    }
    return { passwordChangeRequired: true, email: user.email };
  }

  // 6. Generate a new unique sessionId and persist to DB (invalidates any older session for this user)
  const newSessionId = crypto.randomUUID();
  await authRepository.updateUserActiveSession(user.userId, newSessionId);

  // Set the single active session for this role (Admin or Student)
  activeRoleSessions.set(sessionKey(user), {
    userId: user.userId,
    sessionId: newSessionId,
    loggedInAt: Date.now(),
  });

  // 7. Generate tokens embedding the active sessionId
  const { accessToken, refreshToken } = generateTokenPair(user, newSessionId);

  return {
    user: {
      userId: user.userId,
      fullName: user.fullName,
      email: user.email,
      phone: user.phone,
      role: user.role,
      staffPermissions: user.staffPermissions || [],
      status: user.status,
      profileImage: user.profileImage,
      student: user.student || null,
      instructor: user.instructor || null,
    },
    accessToken,
    refreshToken,
    sessionId: newSessionId,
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
    const error = new Error("Your access to the LMS portal has been suspended by an administrator. Please contact support.");
    error.statusCode = 403;
    throw error;
  }

  if (user.status === "PENDING") {
    const error = new Error("Your account is pending verification.");
    error.statusCode = 403;
    throw error;
  }

  // Verify that this refresh token's sessionId matches the current active session in DB (if set)
  if (decoded.sessionId && user.currentSessionId && decoded.sessionId !== user.currentSessionId) {
    const error = new Error("Session has been terminated because this account was logged in from another browser or window.");
    error.statusCode = 401;
    throw error;
  }

  // Single session enforcement per role across different browsers/tabs
  const roleSession = activeRoleSessions.get(sessionKey(user));
  if (roleSession && (roleSession.userId !== user.userId || (decoded.sessionId && roleSession.sessionId !== decoded.sessionId))) {
    const error = new Error("Session has been terminated because another account with this role was logged in.");
    error.statusCode = 401;
    throw error;
  }

  const activeSessionId = user.currentSessionId || decoded.sessionId || crypto.randomUUID();
  const tokens = generateTokenPair(user, activeSessionId);

  return {
    user: {
      userId: user.userId,
      fullName: user.fullName,
      email: user.email,
      phone: user.phone,
      role: user.role,
      staffPermissions: user.staffPermissions || [],
      status: user.status,
      profileImage: user.profileImage,
      student: user.student || null,
      instructor: user.instructor || null,
    },
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    sessionId: activeSessionId,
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
 * Logout handler (acknowledges session termination and clears DB session if matched)
 * @param {object} [requestingUser]
 * @returns {Promise<object>}
 */
async function logout(requestingUser) {
  if (requestingUser && requestingUser.userId) {
    try {
      const activeSession = await authRepository.getUserActiveSession(requestingUser.userId);
      if (!requestingUser.sessionId || activeSession === requestingUser.sessionId) {
        await authRepository.updateUserActiveSession(requestingUser.userId, null);
      }
      if (requestingUser.role) {
        const roleSession = activeRoleSessions.get(sessionKey(requestingUser));
        if (roleSession && roleSession.sessionId === requestingUser.sessionId) {
          activeRoleSessions.delete(sessionKey(requestingUser));
        }
      }
    } catch {
      // Continue without breaking logout
    }
  }
  return { message: "Logged out successfully" };
}

/**
 * Check if current token session matches the active session in DB
 * @param {object} requestingUser
 * @returns {Promise<object>}
 */
async function checkSession(requestingUser) {
  if (!requestingUser || !requestingUser.userId) {
    return { active: false, reason: "unauthenticated" };
  }
  const activeSession = await authRepository.getUserActiveSession(requestingUser.userId);
  if (activeSession && requestingUser.sessionId && requestingUser.sessionId !== activeSession) {
    return { active: false, reason: "concurrent_session" };
  }

  // Single session enforcement per role across different browsers/tabs
  if (requestingUser.role) {
    const roleSession = activeRoleSessions.get(sessionKey(requestingUser));
    if (roleSession) {
      if (
        roleSession.userId !== requestingUser.userId ||
        (requestingUser.sessionId && roleSession.sessionId !== requestingUser.sessionId)
      ) {
        return { active: false, reason: "concurrent_session" };
      }
    }
  }

  return { active: true };
}

/**
 * Set new password on first login & issue authenticated tokens
 * @param {object} inputData
 * @param {string} inputData.email
 * @param {string} inputData.currentPassword
 * @param {string} inputData.newPassword
 * @param {string} [inputData.otp] - emailed code; required after staff set the password
 * @returns {Promise<object>}
 */
async function firstTimePasswordReset(inputData) {
  if (!inputData || typeof inputData !== "object") {
    const error = new Error("Request body is required");
    error.statusCode = 400;
    throw error;
  }

  const { email, currentPassword, newPassword, otp } = inputData;

  if (!isValidEmail(email)) {
    const error = new Error("A valid email address is required");
    error.statusCode = 400;
    throw error;
  }
  const normalizedEmail = normalizeEmail(email);

  if (!isNonEmptyString(currentPassword)) {
    const error = new Error("Current temporary password is required");
    error.statusCode = 400;
    throw error;
  }

  if (!isNonEmptyString(newPassword) || newPassword.length < 8) {
    const error = new Error("New password must be at least 8 characters long");
    error.statusCode = 400;
    throw error;
  }

  const user = await authRepository.findUserByEmailWithProfile(normalizedEmail);
  if (!user) {
    const error = new Error("Invalid credentials or user not found");
    error.statusCode = 401;
    throw error;
  }

  const isMatch = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!isMatch) {
    const error = new Error("Invalid current password");
    error.statusCode = 401;
    throw error;
  }

  if (user.status === "INACTIVE") {
    const error = new Error("Your access to the LMS portal has been suspended by an administrator. Please contact support.");
    error.statusCode = 403;
    throw error;
  }

  if (user.mustChangePassword) {
    if (newPassword === currentPassword) {
      const error = new Error("Choose a new password that is different from the one-time password");
      error.statusCode = 400;
      throw error;
    }
    await consumeOtp(normalizedEmail, otp);
  }

  // Hash new password and update
  const newPasswordHash = await bcrypt.hash(newPassword, 12);
  await authRepository.updateUserPassword(user.userId, newPasswordHash);

  // Generate unique session id
  const activeSessionId = crypto.randomUUID();
  await authRepository.updateUserActiveSession(user.userId, activeSessionId);

  // Set the single active session for this role (Admin or Student)
  activeRoleSessions.set(sessionKey(user), {
    userId: user.userId,
    sessionId: activeSessionId,
    loggedInAt: Date.now(),
  });

  // Issue authenticated tokens with sessionId embedded
  const { accessToken, refreshToken } = generateTokenPair(user, activeSessionId);

  return {
    user: {
      userId: user.userId,
      fullName: user.fullName,
      email: user.email,
      phone: user.phone,
      role: user.role,
      staffPermissions: user.staffPermissions || [],
      status: user.status,
      profileImage: user.profileImage,
      student: user.student,
      instructor: user.instructor,
    },
    accessToken,
    refreshToken,
    sessionId: activeSessionId,
  };
}

// Password-reset codes live in the password_reset_otps table (one per email),
// not in process memory: on serverless hosting the request that sends a code
// and the one that checks it can be served by different instances. Only a
// SHA-256 of the code is stored.
const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_RESEND_MS = 60 * 1000;

const hashOtp = (code) => crypto.createHash("sha256").update(String(code)).digest("hex");

function otpMatches(code, codeHash) {
  const a = Buffer.from(hashOtp(code), "hex");
  const b = Buffer.from(codeHash, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function badRequest(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

/**
 * Email a 6-digit code to an address, replacing any earlier one. Within a minute of the
 * last code that one stays valid and nothing is sent, which also caps how fast codes can
 * be guessed.
 * @param {string} email
 * @param {object|null} user - the account, or null for an unknown address (nothing is sent)
 * @returns {Promise<{ sent: boolean }>}
 */
async function issueOtp(email, user) {
  const normalizedEmail = normalizeEmail(email);
  await prisma.passwordResetOtp.deleteMany({ where: { expiresAt: { lte: new Date() } } });

  const current = await prisma.passwordResetOtp.findUnique({ where: { email: normalizedEmail } });
  if (current && current.userId === (user?.userId ?? null) && Date.now() - current.createdAt.getTime() < OTP_RESEND_MS) {
    return { sent: true };
  }

  const code = crypto.randomInt(100000, 1000000).toString();
  const fields = {
    codeHash: hashOtp(code),
    userId: user ? user.userId : null,
    attempts: 0,
    expiresAt: new Date(Date.now() + OTP_TTL_MS),
    createdAt: new Date(),
  };
  await prisma.passwordResetOtp.upsert({
    where: { email: normalizedEmail },
    create: { email: normalizedEmail, ...fields },
    update: fields,
  });
  if (!user) return { sent: false };

  const result = await emailService.sendPasswordResetOtpEmail({
    to: user.email,
    fullName: user.fullName,
    otpCode: code,
    expiresInMins: OTP_TTL_MS / 60000,
  });
  if (result?.sent === false) {
    // Let them ask again straight away: this code never reached them
    await prisma.passwordResetOtp.deleteMany({ where: { email: normalizedEmail, codeHash: fields.codeHash } });
    return { sent: false };
  }
  return { sent: true };
}

/**
 * Check a code and use it up, or throw. Returns the account it was sent to.
 * @returns {Promise<{ userId: number|null }>}
 */
async function consumeOtp(normalizedEmail, otp) {
  if (!isNonEmptyString(otp) || otp.trim().length !== 6) {
    throw badRequest("Please enter a valid 6-digit verification code");
  }
  const expired = "Verification code has expired or is invalid. Please request a new code.";
  const entry = await prisma.passwordResetOtp.findUnique({ where: { email: normalizedEmail } });
  if (!entry || entry.expiresAt.getTime() <= Date.now()) throw badRequest(expired);

  // The attempt is counted before the code is compared, in the database, so parallel
  // guesses on any instance cannot go past the limit
  const counted = await prisma.passwordResetOtp.updateMany({
    where: { email: normalizedEmail, codeHash: entry.codeHash, attempts: { lt: OTP_MAX_ATTEMPTS } },
    data: { attempts: { increment: 1 } },
  });
  if (counted.count === 0) {
    throw badRequest("Too many failed attempts. Please wait a minute, then request a new verification code.");
  }
  if (!otpMatches(otp.trim(), entry.codeHash)) {
    const remaining = OTP_MAX_ATTEMPTS - entry.attempts - 1;
    throw badRequest(`Incorrect verification code. ${remaining > 0 ? `${remaining} attempts remaining.` : "Please request a new code."}`);
  }

  // deleteMany reports how many rows went, so two simultaneous correct submissions
  // cannot both succeed
  const consumed = await prisma.passwordResetOtp.deleteMany({ where: { email: normalizedEmail, codeHash: entry.codeHash } });
  if (consumed.count === 0) throw badRequest(expired);
  return { userId: entry.userId };
}

/**
 * Request password reset with 6-digit OTP email
 * @param {string} email
 * @returns {Promise<{ message: string }>}
 */
async function requestPasswordReset(email) {
  if (!isValidEmail(email)) throw badRequest("A valid email address is required");
  await issueOtp(email, await authRepository.findUserByEmailWithProfile(normalizeEmail(email)));
  // The same answer whether or not the account exists
  return {
    message: "A 6-digit verification code has been sent to your email address.",
  };
}

/**
 * Verify 6-digit OTP code and return single-use resetToken
 * @param {object} inputData
 * @param {string} inputData.email
 * @param {string} inputData.otp
 * @returns {Promise<{ message: string, resetToken: string }>}
 */
async function verifyPasswordResetOtp(inputData) {
  if (!inputData || typeof inputData !== "object") throw badRequest("Request body is required");
  const { email, otp } = inputData;
  if (!isValidEmail(email)) throw badRequest("A valid email address is required");

  const normalizedEmail = normalizeEmail(email);
  const { userId } = await consumeOtp(normalizedEmail, otp);

  // Generate a temporary 15-minute reset token
  const resetToken = jwt.sign(
    { userId, email: normalizedEmail, purpose: "otp_verified_reset" },
    JWT_ACCESS_SECRET,
    { expiresIn: "15m" }
  );

  return {
    message: "Verification code confirmed successfully.",
    resetToken,
  };
}

/**
 * Reset password using verification token
 * @param {object} inputData
 * @param {string} inputData.token
 * @param {string} inputData.newPassword
 * @returns {Promise<{ message: string }>}
 */
async function resetPassword(inputData) {
  if (!inputData || typeof inputData !== "object") {
    const error = new Error("Request body is required");
    error.statusCode = 400;
    throw error;
  }

  const { token, newPassword } = inputData;

  if (!isNonEmptyString(token)) {
    const error = new Error("Reset token is required");
    error.statusCode = 400;
    throw error;
  }

  if (!isNonEmptyString(newPassword) || newPassword.length < 8) {
    const error = new Error("New password must be at least 8 characters long");
    error.statusCode = 400;
    throw error;
  }

  let decoded;
  try {
    decoded = jwt.verify(token, JWT_ACCESS_SECRET);
  } catch (err) {
    const error = new Error("The reset session has expired or is invalid. Please start over.");
    error.statusCode = 400;
    throw error;
  }

  if (!decoded || (decoded.purpose !== "otp_verified_reset" && decoded.purpose !== "password_reset") || !decoded.userId) {
    const error = new Error("Invalid reset session payload");
    error.statusCode = 400;
    throw error;
  }

  const user = await authRepository.findUserByIdWithProfile(decoded.userId);
  if (!user) {
    const error = new Error("Account not found");
    error.statusCode = 404;
    throw error;
  }

  // Hash new password and update user in database
  const newPasswordHash = await bcrypt.hash(newPassword, 12);
  await authRepository.updateUserPassword(user.userId, newPasswordHash);

  return {
    message: "Your password has been successfully updated. You may now sign in with your new password.",
  };
}

module.exports = {
  login,
  refreshToken,
  getMe,
  logout,
  checkSession,
  firstTimePasswordReset,
  requestPasswordReset,
  verifyPasswordResetOtp,
  resetPassword,
};


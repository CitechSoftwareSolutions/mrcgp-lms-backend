const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const prisma = require("../config/db");
const emailService = require("./email.service");
const { AppError, BadRequestError, ConflictError, NotFoundError } = require("../utils/errors");

/**
 * One-time passwords set by staff. The password is only ever emailed to its owner: staff
 * never see it. Signing in with it emails a 6-digit code, and only that code lets the
 * owner choose their own password (auth.service firstTimePasswordReset).
 */
const SALT_ROUNDS = 12;
// No characters that are easily mixed up: 0/O, 1/l/I
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
const ROLE_LABELS = { ADMIN: "Admin", MANAGER: "Manager" };

/** e.g. "Kx7m-Pq4t-Wn8s" */
function generatePassword() {
  const group = () => Array.from({ length: 4 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join("");
  return [group(), group(), group()].join("-");
}

/** @returns {Promise<{ password: string, fields: object }>} what to save for it, which also signs the owner out */
async function prepare() {
  const password = generatePassword();
  return {
    password,
    fields: {
      passwordHash: await bcrypt.hash(password, SALT_ROUNDS),
      mustChangePassword: true,
      // No existing session matches the new id
      currentSessionId: crypto.randomUUID(),
    },
  };
}

function sendTo(user, password, { isNew = false } = {}) {
  return emailService.sendOneTimePasswordEmail({
    to: user.email,
    fullName: user.fullName,
    password,
    isNew,
    roleLabel: ROLE_LABELS[user.role],
    studentCode: user.student?.studentCode,
  });
}

/**
 * Replace an account's password with a one-time one and email it. If the email cannot be
 * sent the old password is put back, so nobody is locked out by a mail problem.
 */
async function reset(user, { enableLogin = false } = {}) {
  if (user.status !== "ACTIVE" && !enableLogin) {
    throw new ConflictError("This account's login is switched off. Switch it on together with the reset.");
  }
  const { password, fields } = await prepare();
  await prisma.user.update({
    where: { userId: user.userId },
    data: { ...fields, ...(enableLogin ? { status: "ACTIVE" } : {}) },
  });

  const result = await sendTo(user, password);
  if (!result.sent) {
    const { passwordHash, mustChangePassword, currentSessionId, status } = user;
    await prisma.user.updateMany({
      // Only while it is still our password: a newer reset must not be undone
      where: { userId: user.userId, passwordHash: fields.passwordHash },
      data: { passwordHash, mustChangePassword, currentSessionId, status },
    });
    throw new AppError("The email could not be sent, so the password was not changed. Please try again.", 502);
  }
  return { email: user.email, status: enableLogin ? "ACTIVE" : user.status };
}

/** Reset a student's password (admin, super admin, or a manager with the Students area) */
async function resetStudentPassword(studentIdParam, body = {}) {
  const studentId = Number(studentIdParam);
  if (!Number.isInteger(studentId) || studentId <= 0) throw new BadRequestError("Invalid student ID");
  const user = await prisma.user.findFirst({
    where: { role: "STUDENT", student: { studentId } },
    include: { student: { select: { studentCode: true } } },
  });
  if (!user) throw new NotFoundError("Student not found");
  return reset(user, { enableLogin: body?.enableLogin === true });
}

module.exports = { prepare, sendTo, reset, resetStudentPassword };

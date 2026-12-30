const crypto = require("crypto");
const prisma = require("../config/db");
const { STAFF_PERMISSIONS } = require("../config/staffPermissions");
const oneTimePassword = require("./oneTimePassword.service");
const { BadRequestError, NotFoundError, ConflictError } = require("../utils/errors");
const { isValidEmail, normalizeEmail } = require("../utils/validation.util");

/** Staff accounts, managed by the super admin. Super admins themselves are made with
 *  scripts/make_super_admin.js, so a stolen browser session cannot create another one. */
const ASSIGNABLE_ROLES = ["ADMIN", "MANAGER"];

const select = {
  userId: true, fullName: true, email: true, phone: true, role: true, status: true,
  staffPermissions: true, mustChangePassword: true, createdAt: true,
};

function parseName(value) {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name || name.length > 100) throw new BadRequestError("Full name is required (up to 100 characters)");
  return name;
}

function parseRole(value) {
  if (!ASSIGNABLE_ROLES.includes(value)) throw new BadRequestError("Role must be ADMIN or MANAGER");
  return value;
}

function parsePermissions(value, role) {
  if (role !== "MANAGER") return [];
  const valid = Array.isArray(value) && value.every((p) => typeof p === "string" && Object.hasOwn(STAFF_PERMISSIONS, p));
  if (!valid || value.length === 0) throw new BadRequestError("Choose at least one area this manager can use");
  return [...new Set(value)];
}

async function listAccounts() {
  const accounts = await prisma.user.findMany({
    where: { role: { in: ["SUPER_ADMIN", ...ASSIGNABLE_ROLES] } },
    orderBy: [{ role: "asc" }, { fullName: "asc" }],
    select,
  });
  return { accounts, permissions: Object.entries(STAFF_PERMISSIONS).map(([key, label]) => ({ key, label })) };
}

/**
 * Create an account and email its owner a one-time password. The account stands even if
 * the email fails (`emailSent` is false); a reset sends a fresh one.
 */
async function createAccount(body = {}) {
  const role = parseRole(body.role);
  if (!isValidEmail(body.email)) throw new BadRequestError("Enter a valid email address");
  const email = normalizeEmail(body.email);
  const { password, fields } = await oneTimePassword.prepare();
  const data = {
    ...fields,
    fullName: parseName(body.fullName),
    email,
    role,
    status: "ACTIVE",
    staffPermissions: parsePermissions(body.permissions, role),
  };
  const taken = await prisma.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { userId: true } });
  if (taken) throw new ConflictError("An account with this email already exists");
  const account = await prisma.user.create({ data, select });
  const { sent } = await oneTimePassword.sendTo(account, password, { isNew: true });
  return { ...account, emailSent: sent };
}

async function findStaff(userIdParam, options) {
  const userId = Number(userIdParam);
  const account = Number.isInteger(userId) && userId > 0 ? await prisma.user.findUnique({ where: { userId }, ...options }) : null;
  // Students and super admins look like "not found" here: this screen cannot change them
  if (!account || !ASSIGNABLE_ROLES.includes(account.role)) throw new NotFoundError("Staff account not found");
  return account;
}

/** Email a manager or admin a new one-time password */
async function resetPassword(userIdParam) {
  return oneTimePassword.reset(await findStaff(userIdParam));
}

/** Change a manager's or admin's name, role, areas or status */
async function updateAccount(userIdParam, body = {}) {
  const current = await findStaff(userIdParam, { select });
  const { userId } = current;

  const data = {};
  if (body.fullName !== undefined) data.fullName = parseName(body.fullName);
  if (body.role !== undefined) data.role = parseRole(body.role);
  if (body.role !== undefined || body.permissions !== undefined) {
    data.staffPermissions = parsePermissions(body.permissions ?? current.staffPermissions, data.role ?? current.role);
  }
  if (body.status !== undefined) {
    if (!["ACTIVE", "INACTIVE"].includes(body.status)) throw new BadRequestError("Status must be ACTIVE or INACTIVE");
    data.status = body.status;
  }
  // Signs them out everywhere: no existing session matches the new id
  if (data.status === "INACTIVE") data.currentSessionId = crypto.randomUUID();
  if (Object.keys(data).length === 0) throw new BadRequestError("Nothing to change");

  return prisma.user.update({ where: { userId }, data, select });
}

module.exports = { listAccounts, createAccount, updateAccount, resetPassword };

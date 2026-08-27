const bcrypt = require("bcryptjs");
const studentRepository = require("../repositories/student.repository");
const { createToken } = require("../middleware/auth.middleware");

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BCRYPT_SALT_ROUNDS = 10;

/**
 * Generate a unique student code in the format STU-YYYY-XXXXX
 * @returns {Promise<string>}
 */
async function generateStudentCode() {
  const currentYear = new Date().getFullYear();
  let unique = false;
  let candidateCode = "";

  while (!unique) {
    const randomDigits = Math.floor(10000 + Math.random() * 90000);
    candidateCode = `STU-${currentYear}-${randomDigits}`;

    const existing = await studentRepository.findStudentByCode(candidateCode);
    if (!existing) {
      unique = true;
    }
  }

  return candidateCode;
}

/**
 * Validate and register a new student (doctor)
 * @param {object} inputData
 * @returns {Promise<object>}
 */
async function registerStudent(inputData) {
  if (!inputData || typeof inputData !== "object") {
    const error = new Error("Request body is required");
    error.statusCode = 400;
    throw error;
  }

  const { fullName, email, password, phone, dob, address } = inputData;

  // 1. Validate fullName
  if (!fullName || typeof fullName !== "string" || fullName.trim().length < 2) {
    const error = new Error("Full name is required and must be at least 2 characters long");
    error.statusCode = 400;
    throw error;
  }
  const normalizedFullName = fullName.trim();

  // 2. Validate email
  if (!email || typeof email !== "string" || !EMAIL_REGEX.test(email.trim())) {
    const error = new Error("A valid email address is required");
    error.statusCode = 400;
    throw error;
  }
  const normalizedEmail = email.trim().toLowerCase();

  // 3. Validate password
  if (!password || typeof password !== "string" || password.length < 8) {
    const error = new Error("Password is required and must be at least 8 characters long");
    error.statusCode = 400;
    throw error;
  }

  // 4. Validate optional phone
  let normalizedPhone = null;
  if (phone !== undefined && phone !== null && typeof phone === "string") {
    const trimmedPhone = phone.trim();
    if (trimmedPhone.length > 0) {
      normalizedPhone = trimmedPhone;
    }
  }

  // 5. Validate optional DOB
  let parsedDob = null;
  if (dob !== undefined && dob !== null && dob !== "") {
    const dateObj = new Date(dob);
    if (isNaN(dateObj.getTime())) {
      const error = new Error("Invalid date of birth format. Please provide a valid date");
      error.statusCode = 400;
      throw error;
    }
    parsedDob = dateObj;
  }

  // 6. Validate optional address
  let normalizedAddress = null;
  if (address !== undefined && address !== null && typeof address === "string") {
    const trimmedAddress = address.trim();
    if (trimmedAddress.length > 0) {
      normalizedAddress = trimmedAddress;
    }
  }

  // 7. Check for duplicate email
  const existingUser = await studentRepository.findUserByEmail(normalizedEmail);
  if (existingUser) {
    const error = new Error("An account with this email address already exists");
    error.statusCode = 409;
    throw error;
  }

  // 8. Hash password
  const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);

  // 9. Generate unique student code
  const studentCode = await generateStudentCode();

  // 10. Prepare payloads
  const userData = {
    fullName: normalizedFullName,
    email: normalizedEmail,
    phone: normalizedPhone,
    passwordHash,
    role: "STUDENT",
    status: "ACTIVE",
  };

  const studentData = {
    studentCode,
    dob: parsedDob,
    address: normalizedAddress,
  };

  // 11. Create User and Student records atomically
  const { user, student } = await studentRepository.createStudentWithUser({
    userData,
    studentData,
  });

  // 12. Generate access token
  const tokenPayload = {
    userId: user.userId,
    email: user.email,
    role: user.role,
    studentId: student.studentId,
  };
  const accessToken = createToken(tokenPayload);

  // 13. Return sanitized response
  return {
    user: {
      userId: user.userId,
      fullName: user.fullName,
      email: user.email,
      phone: user.phone,
      role: user.role,
      status: user.status,
      createdAt: user.createdAt,
    },
    student: {
      studentId: student.studentId,
      studentCode: student.studentCode,
      dob: student.dob,
      address: student.address,
    },
    accessToken,
  };
}

module.exports = {
  registerStudent,
  generateStudentCode,
};


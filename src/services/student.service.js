const bcrypt = require("bcryptjs");
const studentRepository = require("../repositories/student.repository");
const { createToken } = require("../middleware/auth.middleware");

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BCRYPT_SALT_ROUNDS = 10;
const ALLOWED_USER_STATUSES = ["ACTIVE", "INACTIVE", "PENDING"];
const ALLOWED_SORT_FIELDS = ["createdAt", "fullName", "email", "studentCode"];
const ALLOWED_SORT_ORDERS = ["asc", "desc"];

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

/**
 * Get paginated, searched, and filtered list of students
 * @param {object} queryParams
 * @returns {Promise<object>}
 */
async function getStudents(queryParams = {}) {
  const {
    search,
    status,
    batchId,
    courseId,
    page = 1,
    limit = 10,
    sortBy = "createdAt",
    sortOrder = "desc",
  } = queryParams;

  // 1. Sanitize pagination parameters
  const parsedPage = Math.max(1, parseInt(page, 10) || 1);
  const parsedLimit = Math.min(100, Math.max(1, parseInt(limit, 10) || 10));
  const skip = (parsedPage - 1) * parsedLimit;

  // 2. Build where clause
  const where = {};

  // Search filter (fullName, email, phone, studentCode)
  if (search && typeof search === "string" && search.trim().length > 0) {
    const term = search.trim();
    where.OR = [
      { studentCode: { contains: term, mode: "insensitive" } },
      { user: { fullName: { contains: term, mode: "insensitive" } } },
      { user: { email: { contains: term, mode: "insensitive" } } },
      { user: { phone: { contains: term, mode: "insensitive" } } },
    ];
  }

  // User status filter
  if (status && typeof status === "string") {
    const upperStatus = status.trim().toUpperCase();
    if (ALLOWED_USER_STATUSES.includes(upperStatus)) {
      where.user = {
        ...(where.user || {}),
        status: upperStatus,
      };
    } else {
      const error = new Error(`Invalid status filter. Allowed values: ${ALLOWED_USER_STATUSES.join(", ")}`);
      error.statusCode = 400;
      throw error;
    }
  }

  // Batch ID filter
  if (batchId !== undefined && batchId !== null && batchId !== "") {
    const parsedBatchId = parseInt(batchId, 10);
    if (isNaN(parsedBatchId) || parsedBatchId <= 0) {
      const error = new Error("batchId must be a valid positive integer");
      error.statusCode = 400;
      throw error;
    }
    where.enrollments = {
      some: {
        batchId: parsedBatchId,
      },
    };
  }

  // Course ID filter
  if (courseId !== undefined && courseId !== null && courseId !== "") {
    const parsedCourseId = parseInt(courseId, 10);
    if (isNaN(parsedCourseId) || parsedCourseId <= 0) {
      const error = new Error("courseId must be a valid positive integer");
      error.statusCode = 400;
      throw error;
    }
    where.enrollments = {
      ...(where.enrollments || {}),
      some: {
        ...(where.enrollments?.some || {}),
        batch: {
          courseId: parsedCourseId,
        },
      },
    };
  }

  // 3. Build sorting
  const normalizedSortBy = ALLOWED_SORT_FIELDS.includes(sortBy) ? sortBy : "createdAt";
  const normalizedSortOrder = ALLOWED_SORT_ORDERS.includes(sortOrder?.toLowerCase()) ? sortOrder.toLowerCase() : "desc";

  let orderBy;
  if (normalizedSortBy === "studentCode") {
    orderBy = { studentCode: normalizedSortOrder };
  } else {
    orderBy = { user: { [normalizedSortBy]: normalizedSortOrder } };
  }

  // 4. Concurrently fetch students and count total matching
  const [students, total] = await Promise.all([
    studentRepository.findStudents({ where, skip, take: parsedLimit, orderBy }),
    studentRepository.countStudents({ where }),
  ]);

  const totalPages = Math.ceil(total / parsedLimit);

  return {
    students,
    pagination: {
      total,
      page: parsedPage,
      limit: parsedLimit,
      totalPages,
      hasNextPage: parsedPage < totalPages,
      hasPrevPage: parsedPage > 1,
    },
  };
}

/**
 * Get detailed student profile by ID
 * @param {string|number} idParam
 * @param {object} requestingUser
 * @returns {Promise<object>}
 */
async function getStudentById(idParam, requestingUser) {
  const studentId = parseInt(idParam, 10);
  if (isNaN(studentId) || studentId <= 0) {
    const error = new Error("Invalid student ID. Must be a positive integer");
    error.statusCode = 400;
    throw error;
  }

  const student = await studentRepository.findStudentById(studentId);
  if (!student) {
    const error = new Error("Student not found");
    error.statusCode = 404;
    throw error;
  }

  // Authorization: Student can only view their own profile; Admin/Instructor can view any
  if (
    requestingUser &&
    requestingUser.role === "STUDENT" &&
    requestingUser.studentId !== student.studentId &&
    requestingUser.userId !== student.userId
  ) {
    const error = new Error("Access denied: You can only view your own student profile");
    error.statusCode = 403;
    throw error;
  }

  return student;
}

/**
 * Update student profile data and linked user record
 * @param {string|number} idParam
 * @param {object} inputData
 * @param {object} requestingUser
 * @returns {Promise<object>}
 */
async function updateStudent(idParam, inputData, requestingUser) {
  const studentId = parseInt(idParam, 10);
  if (isNaN(studentId) || studentId <= 0) {
    const error = new Error("Invalid student ID. Must be a positive integer");
    error.statusCode = 400;
    throw error;
  }

  if (!inputData || typeof inputData !== "object") {
    const error = new Error("Request body is required");
    error.statusCode = 400;
    throw error;
  }

  const existingStudent = await studentRepository.findStudentById(studentId);
  if (!existingStudent) {
    const error = new Error("Student not found");
    error.statusCode = 404;
    throw error;
  }

  // Authorization: Student can only update their own profile; Admin can update any; Instructor cannot modify
  if (!requestingUser) {
    const error = new Error("Authentication required");
    error.statusCode = 401;
    throw error;
  }

  if (requestingUser.role === "STUDENT") {
    if (
      requestingUser.studentId !== existingStudent.studentId &&
      requestingUser.userId !== existingStudent.userId
    ) {
      const error = new Error("Access denied: You can only update your own student profile");
      error.statusCode = 403;
      throw error;
    }
  } else if (requestingUser.role === "INSTRUCTOR") {
    const error = new Error("Access denied: Instructors are not permitted to modify student accounts");
    error.statusCode = 403;
    throw error;
  } else if (requestingUser.role !== "ADMIN") {
    const error = new Error("Access denied: Insufficient permissions");
    error.statusCode = 403;
    throw error;
  }

  const { fullName, email, password, phone, profileImage, status, dob, address } = inputData;
  const userData = {};
  const studentData = {};

  // 1. Full name
  if (fullName !== undefined) {
    if (typeof fullName !== "string" || fullName.trim().length < 2) {
      const error = new Error("Full name must be at least 2 characters long");
      error.statusCode = 400;
      throw error;
    }
    userData.fullName = fullName.trim();
  }

  // 2. Email update
  if (email !== undefined) {
    if (typeof email !== "string" || !EMAIL_REGEX.test(email.trim())) {
      const error = new Error("A valid email address is required");
      error.statusCode = 400;
      throw error;
    }
    const normalizedEmail = email.trim().toLowerCase();
    if (normalizedEmail !== existingStudent.user.email) {
      const duplicateUser = await studentRepository.findUserByEmail(normalizedEmail);
      if (duplicateUser && duplicateUser.userId !== existingStudent.userId) {
        const error = new Error("An account with this email address already exists");
        error.statusCode = 409;
        throw error;
      }
      userData.email = normalizedEmail;
    }
  }

  // 3. Password update
  if (password !== undefined) {
    if (typeof password !== "string" || password.length < 8) {
      const error = new Error("Password must be at least 8 characters long");
      error.statusCode = 400;
      throw error;
    }
    userData.passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);
  }

  // 4. Phone
  if (phone !== undefined) {
    userData.phone = typeof phone === "string" && phone.trim().length > 0 ? phone.trim() : null;
  }

  // 5. Profile Image
  if (profileImage !== undefined) {
    userData.profileImage = typeof profileImage === "string" && profileImage.trim().length > 0 ? profileImage.trim() : null;
  }

  // 6. Status update (Admin only)
  if (status !== undefined) {
    if (requestingUser.role !== "ADMIN") {
      const error = new Error("Access denied: Only administrators can modify account status");
      error.statusCode = 403;
      throw error;
    }
    const upperStatus = typeof status === "string" ? status.trim().toUpperCase() : "";
    if (!ALLOWED_USER_STATUSES.includes(upperStatus)) {
      const error = new Error(`Invalid status. Allowed values: ${ALLOWED_USER_STATUSES.join(", ")}`);
      error.statusCode = 400;
      throw error;
    }
    userData.status = upperStatus;
  }

  // 7. DOB
  if (dob !== undefined) {
    if (dob === null || dob === "") {
      studentData.dob = null;
    } else {
      const dateObj = new Date(dob);
      if (isNaN(dateObj.getTime())) {
        const error = new Error("Invalid date of birth format. Please provide a valid date");
        error.statusCode = 400;
        throw error;
      }
      studentData.dob = dateObj;
    }
  }

  // 8. Address
  if (address !== undefined) {
    studentData.address = typeof address === "string" && address.trim().length > 0 ? address.trim() : null;
  }

  return await studentRepository.updateStudent({
    studentId,
    userId: existingStudent.userId,
    userData,
    studentData,
  });
}

/**
 * Delete a student record and associated user account
 * @param {string|number} idParam
 * @returns {Promise<object>}
 */
async function deleteStudent(idParam) {
  const studentId = parseInt(idParam, 10);
  if (isNaN(studentId) || studentId <= 0) {
    const error = new Error("Invalid student ID. Must be a positive integer");
    error.statusCode = 400;
    throw error;
  }

  const existingStudent = await studentRepository.findStudentById(studentId);
  if (!existingStudent) {
    const error = new Error("Student not found");
    error.statusCode = 404;
    throw error;
  }

  await studentRepository.deleteStudentById(studentId, existingStudent.userId);

  return {
    studentId: existingStudent.studentId,
    studentCode: existingStudent.studentCode,
    fullName: existingStudent.user?.fullName,
    email: existingStudent.user?.email,
  };
}

module.exports = {
  registerStudent,
  generateStudentCode,
  getStudents,
  getStudentById,
  updateStudent,
  deleteStudent,
  ALLOWED_USER_STATUSES,
  ALLOWED_SORT_FIELDS,
  ALLOWED_SORT_ORDERS,
};

const http = require("http");
const app = require("../src/app");
const prisma = require("../src/config/db");
const bcrypt = require("bcryptjs");

let server;
let baseUrl;

async function startServer() {
  return new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, () => {
      const port = server.address().port;
      baseUrl = `http://localhost:${port}`;
      resolve();
    });
  });
}

async function stopServer() {
  return new Promise((resolve) => {
    if (server) {
      server.close(resolve);
    } else {
      resolve();
    }
  });
}

async function runMasterRegressionTests() {
  await startServer();
  let passed = 0;
  let failed = 0;

  async function test(section, title, fn) {
    try {
      await fn();
      console.log(`  ✅ [${section}] ${title}`);
      passed++;
    } catch (err) {
      console.error(`  ❌ [${section}] ${title}`);
      console.error(`     Error: ${err.message}`);
      failed++;
    }
  }

  console.log("\n==========================================================================");
  console.log("   MRCGP LMS — MASTER REGRESSION AUDIT: ALL FUNCTIONALITIES TO DATE");
  console.log("==========================================================================\n");

  const timestamp = Date.now();
  const adminEmail = `admin.audit.${timestamp}@mrcgp.org`;
  const instructorEmail = `instructor.audit.${timestamp}@mrcgp.org`;
  const student1Email = `dr.sarah.${timestamp}@nhs.net`;
  const student2Email = `dr.alex.${timestamp}@nhs.net`;
  const password = "MasterPassword2026!";

  let adminUser, instructorUser;
  let adminTokens, instructorTokens;
  let student1Data, student2Data;
  let createdCourseId = null;

  try {
    // --------------------------------------------------------------------------
    // 0. PREPARATION: Seed Admin & Instructor Accounts
    // --------------------------------------------------------------------------
    console.log("--- SECTION 0: Database & Seed Verification (ENV-SETUP) ---");

    await test("SETUP", "Database connectivity check via Prisma", async () => {
      const result = await prisma.$queryRaw`SELECT 1 as connected`;
      if (!result || result.length === 0) throw new Error("Database query failed");
    });

    await test("SETUP", "Seed Admin and Instructor accounts for RBAC testing", async () => {
      const passwordHash = await bcrypt.hash(password, 10);

      adminUser = await prisma.user.create({
        data: {
          fullName: "System Administrator",
          email: adminEmail,
          passwordHash,
          role: "ADMIN",
          status: "ACTIVE",
        },
      });

      instructorUser = await prisma.user.create({
        data: {
          fullName: "Dr. Lead Instructor",
          email: instructorEmail,
          passwordHash,
          role: "INSTRUCTOR",
          status: "ACTIVE",
          instructor: {
            create: {
              specialization: "Clinical Skills (SCA)",
              bio: "MRCGP Senior Examiner",
            },
          },
        },
        include: { instructor: true },
      });

      if (!adminUser.userId || !instructorUser.userId) {
        throw new Error("Failed to seed admin/instructor users");
      }
    });

    // --------------------------------------------------------------------------
    // 1. AUTHENTICATION MODULE (LMS-AUTH-01, LMS-AUTH-02, LMS-AUTH-03)
    // --------------------------------------------------------------------------
    console.log("\n--- SECTION 1: Authentication & JWT Lifecycle (LMS-AUTH-01, 02, 03) ---");

    await test("AUTH", "Admin login returns JWT token pair & user details", async () => {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: adminEmail, password }),
      });
      const data = await res.json();
      if (res.status !== 200 || !data.data?.accessToken || !data.data?.refreshToken) {
        throw new Error(`Admin login failed: ${JSON.stringify(data)}`);
      }
      adminTokens = data.data;
    });

    await test("AUTH", "Instructor login returns JWT token pair & instructor profile", async () => {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: instructorEmail, password }),
      });
      const data = await res.json();
      if (res.status !== 200 || !data.data?.accessToken) {
        throw new Error(`Instructor login failed: ${JSON.stringify(data)}`);
      }
      instructorTokens = data.data;
    });

    await test("AUTH", "GET /api/auth/me returns authenticated user profile using Bearer token", async () => {
      const res = await fetch(`${baseUrl}/api/auth/me`, {
        method: "GET",
        headers: { Authorization: `Bearer ${adminTokens.accessToken}` },
      });
      const data = await res.json();
      if (res.status !== 200 || data.data.email !== adminEmail || data.data.role !== "ADMIN") {
        throw new Error(`Auth me failed: ${JSON.stringify(data)}`);
      }
    });

    await test("AUTH", "POST /api/auth/refresh issues fresh access & refresh tokens", async () => {
      const res = await fetch(`${baseUrl}/api/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken: adminTokens.refreshToken }),
      });
      const data = await res.json();
      if (res.status !== 200 || !data.data?.accessToken || !data.data?.refreshToken) {
        throw new Error(`Refresh failed: ${JSON.stringify(data)}`);
      }
      adminTokens.accessToken = data.data.accessToken;
      adminTokens.refreshToken = data.data.refreshToken;
    });

    await test("AUTH", "POST /api/auth/logout terminates session with 200 OK", async () => {
      const res = await fetch(`${baseUrl}/api/auth/logout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const data = await res.json();
      if (res.status !== 200 || data.success !== true) {
        throw new Error(`Logout failed: ${JSON.stringify(data)}`);
      }
    });

    await test("AUTH", "Field Validation (LMS-AUTH-03): Rejects invalid login inputs with 400", async () => {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "not-an-email", password: "" }),
      });
      const data = await res.json();
      if (res.status !== 400 || !data.errors?.email || !data.errors?.password) {
        throw new Error(`Validation failed to catch bad input: ${JSON.stringify(data)}`);
      }
    });

    // --------------------------------------------------------------------------
    // 2. STUDENT MODULE (LMS-STU-01, LMS-STU-02, LMS-STU-03, LMS-STU-04)
    // --------------------------------------------------------------------------
    console.log("\n--- SECTION 2: Student Lifecycle (LMS-STU-01, 02, 03, 04) ---");

    await test("STUDENT", "LMS-STU-01: Candidate 1 registration with auto-generated code (STU-YYYY-XXXXX)", async () => {
      const res = await fetch(`${baseUrl}/api/students/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: "Dr. Sarah Jenkins",
          email: student1Email,
          password: password,
          phone: "+447911223344",
          dob: "1992-06-15",
          address: "Royal London Hospital",
        }),
      });
      const data = await res.json();
      if (res.status !== 201 || !data.data?.student?.studentCode.startsWith("STU-")) {
        throw new Error(`Student 1 registration failed: ${JSON.stringify(data)}`);
      }
      student1Data = data.data;
    });

    await test("STUDENT", "LMS-STU-01: Candidate 2 registration", async () => {
      const res = await fetch(`${baseUrl}/api/students/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: "Dr. Alexander Wright",
          email: student2Email,
          password: password,
          phone: "+447700900123",
          dob: "1990-04-12",
          address: "Guy's Hospital, London",
        }),
      });
      const data = await res.json();
      if (res.status !== 201 || !data.data?.student?.studentCode) {
        throw new Error(`Student 2 registration failed: ${JSON.stringify(data)}`);
      }
      student2Data = data.data;
    });

    await test("STUDENT", "LMS-STU-01: Rejects duplicate email registration with 409 Conflict", async () => {
      const res = await fetch(`${baseUrl}/api/students/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: "Dr. Duplicate",
          email: student1Email,
          password: password,
        }),
      });
      if (res.status !== 409) {
        throw new Error(`Expected 409 Conflict for duplicate email, got ${res.status}`);
      }
    });

    await test("STUDENT", "LMS-STU-02: Admin lists and searches students (GET /api/students?search=...)", async () => {
      const res = await fetch(`${baseUrl}/api/students?search=Jenkins`, {
        method: "GET",
        headers: { Authorization: `Bearer ${adminTokens.accessToken}` },
      });
      const data = await res.json();
      if (res.status !== 200 || !Array.isArray(data.data) || data.data.length !== 1) {
        throw new Error(`Search failed: ${JSON.stringify(data)}`);
      }
      if (data.data[0].user.email !== student1Email) {
        throw new Error("Search returned incorrect student record");
      }
    });

    await test("STUDENT", "LMS-STU-02: Instructor lists students successfully", async () => {
      const res = await fetch(`${baseUrl}/api/students`, {
        method: "GET",
        headers: { Authorization: `Bearer ${instructorTokens.accessToken}` },
      });
      const data = await res.json();
      if (res.status !== 200 || !Array.isArray(data.data)) {
        throw new Error(`Instructor list students failed: ${JSON.stringify(data)}`);
      }
    });

    await test("STUDENT", "LMS-STU-02: Student is forbidden from listing all students (403 Forbidden)", async () => {
      const res = await fetch(`${baseUrl}/api/students`, {
        method: "GET",
        headers: { Authorization: `Bearer ${student1Data.accessToken}` },
      });
      if (res.status !== 403) {
        throw new Error(`Expected 403 Forbidden for student listing, got ${res.status}`);
      }
    });

    await test("STUDENT", "LMS-STU-02: Student retrieves their own profile by studentId", async () => {
      const res = await fetch(`${baseUrl}/api/students/${student1Data.student.studentId}`, {
        method: "GET",
        headers: { Authorization: `Bearer ${student1Data.accessToken}` },
      });
      const data = await res.json();
      if (res.status !== 200 || data.data.studentId !== student1Data.student.studentId) {
        throw new Error(`Self view failed: ${JSON.stringify(data)}`);
      }
    });

    await test("STUDENT", "LMS-STU-02: Student is blocked from viewing other student profile (403 Forbidden)", async () => {
      const res = await fetch(`${baseUrl}/api/students/${student2Data.student.studentId}`, {
        method: "GET",
        headers: { Authorization: `Bearer ${student1Data.accessToken}` },
      });
      if (res.status !== 403) {
        throw new Error(`Expected 403 Forbidden for cross-student view, got ${res.status}`);
      }
    });

    await test("STUDENT", "LMS-STU-03: Student updates their own profile details (PATCH /api/students/:id)", async () => {
      const res = await fetch(`${baseUrl}/api/students/${student1Data.student.studentId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${student1Data.accessToken}`,
        },
        body: JSON.stringify({
          phone: "+447999888777",
          address: "Updated St Thomas Hospital, London",
        }),
      });
      const data = await res.json();
      if (res.status !== 200 || data.data.user.phone !== "+447999888777") {
        throw new Error(`Student self-update failed: ${JSON.stringify(data)}`);
      }
    });

    await test("STUDENT", "LMS-STU-03: Student blocked from altering their own status to ACTIVE/INACTIVE (403 Forbidden)", async () => {
      const res = await fetch(`${baseUrl}/api/students/${student1Data.student.studentId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${student1Data.accessToken}`,
        },
        body: JSON.stringify({
          status: "INACTIVE",
        }),
      });
      if (res.status !== 403) {
        throw new Error(`Expected 403 when student attempts to modify account status, got ${res.status}`);
      }
    });

    await test("STUDENT", "LMS-STU-03: Admin updates student account status to PENDING/ACTIVE", async () => {
      const res = await fetch(`${baseUrl}/api/students/${student1Data.student.studentId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminTokens.accessToken}`,
        },
        body: JSON.stringify({
          status: "ACTIVE",
        }),
      });
      const data = await res.json();
      if (res.status !== 200 || data.data.user.status !== "ACTIVE") {
        throw new Error(`Admin status update failed: ${JSON.stringify(data)}`);
      }
    });

    await test("STUDENT", "LMS-STU-04: Non-admin role blocked from deleting student account (403 Forbidden)", async () => {
      const res = await fetch(`${baseUrl}/api/students/${student2Data.student.studentId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${student1Data.accessToken}` },
      });
      if (res.status !== 403) {
        throw new Error(`Expected 403 when non-admin attempts deletion, got ${res.status}`);
      }
    });

    await test("STUDENT", "LMS-STU-04: Admin deletes student 2 with cascade cleanup (DELETE /api/students/:id)", async () => {
      const res = await fetch(`${baseUrl}/api/students/${student2Data.student.studentId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminTokens.accessToken}` },
      });
      const data = await res.json();
      if (res.status !== 200 || data.data.studentId !== student2Data.student.studentId) {
        throw new Error(`Admin delete student failed: ${JSON.stringify(data)}`);
      }

      // Verify deletion
      const checkRes = await fetch(`${baseUrl}/api/students/${student2Data.student.studentId}`, {
        method: "GET",
        headers: { Authorization: `Bearer ${adminTokens.accessToken}` },
      });
      if (checkRes.status !== 404) {
        throw new Error(`Expected 404 for deleted student, got ${checkRes.status}`);
      }
    });

    // --------------------------------------------------------------------------
    // 3. COURSE MODULE (Groundwork)
    // --------------------------------------------------------------------------
    console.log("\n--- SECTION 3: Course Module ---");

    await test("COURSE", "Admin creates a new course (POST /api/courses)", async () => {
      const res = await fetch(`${baseUrl}/api/courses`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminTokens.accessToken}`,
        },
        body: JSON.stringify({
          courseName: "MRCGP AKT Masterclass 2026",
          description: "Comprehensive Applied Knowledge Test preparation course",
          price: 499.99,
          durationWeeks: 12,
          status: "ACTIVE",
        }),
      });
      const data = await res.json();
      if (res.status !== 201 || !data.data?.courseId) {
        throw new Error(`Course creation failed: ${JSON.stringify(data)}`);
      }
      createdCourseId = data.data.courseId;
    });

    await test("COURSE", "Non-admin (Student/Instructor) blocked from creating courses (403 Forbidden)", async () => {
      const res = await fetch(`${baseUrl}/api/courses`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${instructorTokens.accessToken}`,
        },
        body: JSON.stringify({
          courseName: "Unauthorized Course",
          price: 100,
          durationWeeks: 4,
        }),
      });
      if (res.status !== 403) {
        throw new Error(`Expected 403 for non-admin course creation, got ${res.status}`);
      }
    });

    await test("COURSE", "Course creation validates price and positive duration weeks", async () => {
      const res = await fetch(`${baseUrl}/api/courses`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminTokens.accessToken}`,
        },
        body: JSON.stringify({
          courseName: "Invalid Course",
          price: -50,
          durationWeeks: 0,
        }),
      });
      if (res.status !== 400) {
        throw new Error(`Expected 400 for negative price/zero duration, got ${res.status}`);
      }
    });

  } finally {
    // --------------------------------------------------------------------------
    // CLEANUP
    // --------------------------------------------------------------------------
    console.log("\n--- SECTION 4: Teardown & Database State Reset ---");
    try {
      if (createdCourseId) {
        await prisma.course.deleteMany({ where: { courseId: createdCourseId } });
      }
      if (student1Data?.user?.userId) {
        await prisma.student.deleteMany({ where: { userId: student1Data.user.userId } });
        await prisma.user.deleteMany({ where: { userId: student1Data.user.userId } });
      }
      if (instructorUser?.userId) {
        await prisma.instructor.deleteMany({ where: { userId: instructorUser.userId } });
        await prisma.user.deleteMany({ where: { userId: instructorUser.userId } });
      }
      if (adminUser?.userId) {
        await prisma.user.deleteMany({ where: { userId: adminUser.userId } });
      }
      console.log("  🧹 All test records cleaned up successfully.");
    } catch (cleanErr) {
      console.warn("  ⚠️ Teardown warning:", cleanErr.message);
    }
  }

  await stopServer();

  console.log("\n==========================================================================");
  console.log(`   MASTER REGRESSION AUDIT: ${passed} PASSED, ${failed} FAILED`);
  console.log("==========================================================================\n");

  if (failed > 0) {
    process.exit(1);
  }
}

runMasterRegressionTests().catch((err) => {
  console.error("Master regression test runner crashed:", err);
  process.exit(1);
});

const http = require("http");
const app = require("../src/app");
const prisma = require("../src/config/db");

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

async function runComprehensiveTests() {
  await startServer();
  let passed = 0;
  let failed = 0;

  async function test(category, name, fn) {
    try {
      await fn();
      console.log(`  ✅ [${category}] ${name}`);
      passed++;
    } catch (err) {
      console.error(`  ❌ [${category}] ${name}`);
      console.error(`     Reason: ${err.message}`);
      failed++;
    }
  }

  console.log("===============================================================");
  console.log("   COMPREHENSIVE AUDIT & FUNCTIONALITY CHECK: LMS-AUTH-03");
  console.log("===============================================================\n");

  const testEmail = `dr.validation.test.${Date.now()}@nhs.net`;
  const testPassword = "ValidPassword2026!";
  let createdUserId = null;
  let validRefreshToken = null;

  // -------------------------------------------------------------
  // Category 1: Login Request Body Structure Validations
  // -------------------------------------------------------------
  console.log("--- 1. Login Request Body Structure ---");

  await test("BODY", "Rejects malformed raw JSON payload with 400 Bad Request", async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{ invalid json format: }",
    });
    const data = await res.json();
    if (res.status !== 400 || data.success !== false) {
      throw new Error(`Expected 400 status & success: false, got ${res.status}`);
    }
  });

  await test("BODY", "Rejects array body with 400 Bad Request", async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify([{ email: "doc@nhs.net", password: "123" }]),
    });
    const data = await res.json();
    if (res.status !== 400 || !data.message.includes("object")) {
      throw new Error(`Expected 400 & object error message, got ${res.status}`);
    }
  });

  await test("BODY", "Simultaneously reports both missing email and missing password", async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const data = await res.json();
    if (res.status !== 400 || !data.errors?.email || !data.errors?.password) {
      throw new Error(`Expected dual errors for email and password, got ${JSON.stringify(data.errors)}`);
    }
  });

  // -------------------------------------------------------------
  // Category 2: Email Format & Type Validations
  // -------------------------------------------------------------
  console.log("\n--- 2. Email Field Validations ---");

  const invalidEmails = [
    { label: "Empty string", val: "" },
    { label: "Whitespace only", val: "   " },
    { label: "Number type", val: 123456 },
    { label: "Boolean type", val: true },
    { label: "Object type", val: { email: "test@nhs.net" } },
    { label: "Missing @ symbol", val: "doctorhospital.nhs.uk" },
    { label: "Missing domain", val: "doctor@" },
    { label: "Missing username", val: "@hospital.nhs.uk" },
    { label: "Missing top-level domain", val: "doctor@hospital" },
    { label: "Contains space", val: "doctor sarah@nhs.net" },
    { label: "Excessively long string (> 255 chars)", val: "a".repeat(250) + "@domain.com" },
  ];

  for (const { label, val } of invalidEmails) {
    await test("EMAIL", `Rejects ${label}`, async () => {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: val, password: "ValidPassword123!" }),
      });
      const data = await res.json();
      if (res.status !== 400 || !data.errors?.email) {
        throw new Error(`Expected 400 & errors.email, got status ${res.status}: ${JSON.stringify(data)}`);
      }
    });
  }

  // -------------------------------------------------------------
  // Category 3: Password Field Validations
  // -------------------------------------------------------------
  console.log("\n--- 3. Password Field Validations ---");

  const invalidPasswords = [
    { label: "Missing field (undefined)", val: undefined },
    { label: "Empty string", val: "" },
    { label: "Whitespace only", val: "     " },
    { label: "Number type", val: 12345678 },
    { label: "Array type", val: ["pass1", "pass2"] },
    { label: "Object type", val: { key: "value" } },
  ];

  for (const { label, val } of invalidPasswords) {
    await test("PASSWORD", `Rejects ${label}`, async () => {
      const payload = { email: "doctor@hospital.nhs.uk" };
      if (val !== undefined) payload.password = val;

      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.status !== 400 || !data.errors?.password) {
        throw new Error(`Expected 400 & errors.password, got ${res.status}: ${JSON.stringify(data)}`);
      }
    });
  }

  // -------------------------------------------------------------
  // Category 4: Refresh Token Validations
  // -------------------------------------------------------------
  console.log("\n--- 4. Refresh Token Field Validations ---");

  const invalidRefreshTokens = [
    { label: "Missing refreshToken field", val: undefined },
    { label: "Empty string", val: "" },
    { label: "Whitespace only", val: "   " },
    { label: "Number type", val: 999888 },
    { label: "Plain text with no dots", val: "randomStringWithoutDots" },
    { label: "Only 2 segments (1 dot)", val: "header.payload" },
    { label: "More than 3 segments (4 dots)", val: "part1.part2.part3.part4" },
    { label: "Empty segments (..)", val: "header..signature" },
  ];

  for (const { label, val } of invalidRefreshTokens) {
    await test("REFRESH", `Rejects ${label}`, async () => {
      const payload = {};
      if (val !== undefined) payload.refreshToken = val;

      const res = await fetch(`${baseUrl}/api/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.status !== 400 || !data.errors?.refreshToken) {
        throw new Error(`Expected 400 & errors.refreshToken, got ${res.status}: ${JSON.stringify(data)}`);
      }
    });
  }

  // -------------------------------------------------------------
  // Category 5: End-to-End Live Workflow with Sanitization
  // -------------------------------------------------------------
  console.log("\n--- 5. End-to-End Authentication & Sanitization Flow ---");

  // Step 5.1: Create a test doctor
  await test("E2E", "Register test candidate doctor account", async () => {
    const res = await fetch(`${baseUrl}/api/students/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: "Dr. Validation Auditor",
        email: testEmail,
        password: testPassword,
        phone: "+447888999000",
        dob: "1991-03-20",
        address: "St Thomas Hospital, London",
      }),
    });
    const data = await res.json();
    if (res.status !== 201 || !data.data?.user?.userId) {
      throw new Error(`Failed to create test user: ${JSON.stringify(data)}`);
    }
    createdUserId = data.data.user.userId;
  });

  // Step 5.2: Login with uppercase and padded whitespace email (tests auto-sanitization)
  await test("E2E", "Login auto-sanitizes email with uppercase letters & surrounding whitespace", async () => {
    const paddedUpperEmail = `   ${testEmail.toUpperCase()}   `;
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: paddedUpperEmail,
        password: testPassword,
      }),
    });
    const data = await res.json();
    if (res.status !== 200 || !data.data?.accessToken || !data.data?.refreshToken) {
      throw new Error(`Login failed with sanitized email: ${JSON.stringify(data)}`);
    }
    validRefreshToken = data.data.refreshToken;
  });

  // Step 5.3: Login with correct format but wrong password (passes validator, reaches auth service -> 401)
  await test("E2E", "Login with incorrect password returns 401 Unauthorized", async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: testEmail,
        password: "IncorrectPassword123!",
      }),
    });
    const data = await res.json();
    if (res.status !== 401 || data.message !== "Invalid email or password") {
      throw new Error(`Expected 401 Invalid credentials, got ${res.status}: ${JSON.stringify(data)}`);
    }
  });

  // Step 5.4: Refresh token with valid JWT issued from login
  await test("E2E", "Refresh token with valid JWT passes validation and returns new tokens", async () => {
    const res = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        refreshToken: validRefreshToken,
      }),
    });
    const data = await res.json();
    if (res.status !== 200 || !data.data?.accessToken || !data.data?.refreshToken) {
      throw new Error(`Token refresh failed: ${JSON.stringify(data)}`);
    }
  });

  // Step 5.5: Refresh token with valid 3-part JWT structure but fake signature
  await test("E2E", "Refresh token with valid 3-part structure but invalid signature returns 401", async () => {
    const fakeToken = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VySWQiOjk5OX0.fakeSignatureHere12345";
    const res = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        refreshToken: fakeToken,
      }),
    });
    const data = await res.json();
    if (res.status !== 401) {
      throw new Error(`Expected 401 for invalid signature, got ${res.status}: ${JSON.stringify(data)}`);
    }
  });

  // Step 5.6: Clean up database record
  if (createdUserId) {
    try {
      await prisma.$transaction(async (tx) => {
        await tx.student.deleteMany({ where: { userId: createdUserId } });
        await tx.user.delete({ where: { userId: createdUserId } });
      });
      console.log(`\n  🧹 Cleaned up temporary test user (ID: ${createdUserId}) from database.`);
    } catch (cleanErr) {
      console.warn(`  ⚠️ Could not clean up user ID ${createdUserId}:`, cleanErr.message);
    }
  }

  await stopServer();

  console.log("\n===============================================================");
  console.log(`   FINAL SUMMARY: ${passed} PASSED, ${failed} FAILED`);
  console.log("===============================================================\n");

  if (failed > 0) {
    process.exit(1);
  }
}

runComprehensiveTests().catch((err) => {
  console.error("Runner encountered fatal error:", err);
  process.exit(1);
});

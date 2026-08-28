const http = require("http");
const app = require("../src/app");

let server;
let baseUrl;

async function startServer() {
  return new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, () => {
      const port = server.address().port;
      baseUrl = `http://localhost:${port}`;
      console.log(`[TEST] Test server listening on ${baseUrl}`);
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

async function runTests() {
  await startServer();
  let passed = 0;
  let failed = 0;

  async function testCase(name, fn) {
    try {
      await fn();
      console.log(`  ✅ PASS: ${name}`);
      passed++;
    } catch (err) {
      console.error(`  ❌ FAIL: ${name}`);
      console.error(`     Error: ${err.message}`);
      failed++;
    }
  }

  console.log("\n=== Testing LMS-AUTH-03 Field Validations ===\n");

  // 1. POST /api/auth/login - Empty request body
  await testCase("Login with empty body returns 400 with validation message", async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const body = await res.json();
    if (res.status !== 400) throw new Error(`Expected 400, got ${res.status}`);
    if (body.success !== false) throw new Error("Expected success: false");
    if (!body.errors?.email || !body.errors?.password) {
      throw new Error(`Expected errors for email and password, got ${JSON.stringify(body.errors)}`);
    }
  });

  // 2. POST /api/auth/login - Missing password
  await testCase("Login with missing password returns 400", async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "doctor@hospital.nhs.uk" }),
    });
    const body = await res.json();
    if (res.status !== 400) throw new Error(`Expected 400, got ${res.status}`);
    if (!body.errors?.password) throw new Error("Expected error for missing password");
  });

  // 3. POST /api/auth/login - Whitespace-only password
  await testCase("Login with whitespace-only password returns 400", async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "doctor@hospital.nhs.uk", password: "   " }),
    });
    const body = await res.json();
    if (res.status !== 400) throw new Error(`Expected 400, got ${res.status}`);
    if (!body.errors?.password) throw new Error("Expected error for blank password");
  });

  // 4. POST /api/auth/login - Malformed emails
  const malformedEmails = ["invalid", "user@", "@domain.com", "user@domain", "user space@test.com"];
  for (const email of malformedEmails) {
    await testCase(`Login with invalid email '${email}' returns 400`, async () => {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password: "ValidPassword123!" }),
      });
      const body = await res.json();
      if (res.status !== 400) throw new Error(`Expected 400, got ${res.status}`);
      if (!body.errors?.email) throw new Error(`Expected error for email '${email}'`);
    });
  }

  // 5. POST /api/auth/refresh - Empty request body
  await testCase("Refresh token with empty body returns 400", async () => {
    const res = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const body = await res.json();
    if (res.status !== 400) throw new Error(`Expected 400, got ${res.status}`);
    if (!body.errors?.refreshToken) throw new Error("Expected error for missing refreshToken");
  });

  // 6. POST /api/auth/refresh - Malformed / non-JWT token
  const invalidTokens = ["invalid_token", "header.payload", "not.a.valid.jwt.with.too.many.dots"];
  for (const token of invalidTokens) {
    await testCase(`Refresh token with malformed token '${token}' returns 400`, async () => {
      const res = await fetch(`${baseUrl}/api/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken: token }),
      });
      const body = await res.json();
      if (res.status !== 400) throw new Error(`Expected 400, got ${res.status}`);
      if (!body.errors?.refreshToken) throw new Error(`Expected error for invalid token '${token}'`);
    });
  }

  // 7. POST /api/auth/login - Non-existent user with valid field formats proceeds to 401 Unauthorized (proves validation passed)
  await testCase("Valid formats for non-existent user pass validation and reach controller (401 Unauthorized)", async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "nonexistent.doctor@nhs.net", password: "SecurePassword123!" }),
    });
    const body = await res.json();
    if (res.status !== 401) throw new Error(`Expected 401 Unauthorized, got ${res.status}`);
    if (body.message !== "Invalid email or password") throw new Error(`Unexpected message: ${body.message}`);
  });

  await stopServer();

  console.log(`\n=== Test Results: ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error("Test runner failed:", err);
  process.exit(1);
});

const { generateTokenPair } = require("../src/middleware/auth.middleware");
const app = require("../src/app");
const http = require("http");

async function testApi() {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  console.log(`Test server running on port ${port}`);

  try {
    // 1. Generate Admin Token
    const adminToken = generateTokenPair({
      userId: 1,
      email: "admin@lms.com",
      role: "ADMIN"
    }).accessToken;

    // 2. Generate Student Token
    const studentToken = generateTokenPair({
      userId: 131,
      email: "student@mrcgplms.com",
      role: "STUDENT",
      student: { studentId: 1 }
    }).accessToken;

    // Test 1: Authenticated Admin Request
    console.log("Testing GET /api/admin/dashboard with ADMIN token...");
    const resAdmin = await fetch(`http://localhost:${port}/api/admin/dashboard?timeRange=month`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const jsonAdmin = await resAdmin.json();
    console.log("Admin response status:", resAdmin.status, "success:", jsonAdmin.success);
    if (resAdmin.status !== 200 || !jsonAdmin.success) {
      throw new Error("Admin request failed");
    }

    // Test 2: Student Request (should be 403 Forbidden)
    console.log("Testing GET /api/admin/dashboard with STUDENT token...");
    const resStudent = await fetch(`http://localhost:${port}/api/admin/dashboard`, {
      headers: { Authorization: `Bearer ${studentToken}` }
    });
    console.log("Student response status:", resStudent.status);
    if (resStudent.status !== 403) {
      throw new Error(`Expected 403 for student token, got ${resStudent.status}`);
    }

    // Test 3: Unauthenticated Request (should be 401 Unauthorized)
    console.log("Testing GET /api/admin/dashboard without token...");
    const resNoAuth = await fetch(`http://localhost:${port}/api/admin/dashboard`);
    console.log("NoAuth response status:", resNoAuth.status);
    if (resNoAuth.status !== 401) {
      throw new Error(`Expected 401 for unauthenticated request, got ${resNoAuth.status}`);
    }

    console.log("\nALL BACKEND API TESTS PASSED SUCCESSFULLY! 🚀");
    server.close();
    process.exit(0);
  } catch (err) {
    console.error("Test Failed:", err);
    server.close();
    process.exit(1);
  }
}

testApi();

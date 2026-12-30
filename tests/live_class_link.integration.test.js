/**
 * DATABASE INTEGRATION TEST: the online class (Zoom) link of a batch.
 * Staff set it; only the batch's own active, paid-up students can read it.
 *
 * Runs the real API against a throwaway local database (it refuses any other host).
 */
const assert = require("assert");
const crypto = require("crypto");

const host = new URL(process.env.DATABASE_URL || "postgresql://missing").hostname;
if (!["localhost", "127.0.0.1"].includes(host)) {
  console.error("Refusing to run: DATABASE_URL must be a local test database.");
  process.exit(1);
}
process.env.JWT_ACCESS_SECRET ||= "test-access";
process.env.JWT_REFRESH_SECRET ||= "test-refresh";

const emailPath = require.resolve("../src/services/email.service");
require.cache[emailPath] = {
  id: emailPath, filename: emailPath, loaded: true,
  exports: new Proxy({}, { get: () => async () => ({ sent: true }) }),
};

const bcrypt = require("bcryptjs");
const prisma = require("../src/config/db");
const app = require("../src/app");

const tag = crypto.randomBytes(4).toString("hex");
const PASSWORD = "Test-pass-123";
const ZOOM = `https://zoom.us/j/123456789?pwd=${tag}`;
const day = (n) => new Date(Date.now() + n * 864e5);
let base;
let passed = 0;
let failed = 0;
async function test(name, fn) {
  try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
  catch (error) { failed += 1; console.error(`  ❌ ${name}\n     ${error.stack.split("\n").slice(0, 3).join("\n     ")}`); }
}
async function call(method, path, { token, body } = {}) {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

async function main() {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;

  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  const at = (n) => `${n}-${tag}@example.test`;
  const mk = (name, role, over = {}) =>
    prisma.user.create({ data: { fullName: name, email: at(name), passwordHash, role, status: "ACTIVE", ...over } });
  // Signed in just before use: students' sign-ins currently replace one another
  const tokenFor = async (name) => (await call("POST", "/auth/login", { body: { email: at(name), password: PASSWORD } })).body.data.accessToken;
  await mk("admin", "ADMIN");
  await mk("coursesmgr", "MANAGER", { staffPermissions: ["COURSES"] });
  await mk("eventsmgr", "MANAGER", { staffPermissions: ["EVENTS"] });
  const [adm, cMgr, eMgr] = [await tokenFor("admin"), await tokenFor("coursesmgr"), await tokenFor("eventsmgr")];

  const course = await prisma.course.create({ data: { courseName: `Live ${tag}`, description: "x", durationWeeks: 12, price: 100, status: "ACTIVE" } });
  const mkBatch = (batchName, over = {}) =>
    prisma.batch.create({ data: { courseId: course.courseId, batchName, capacity: 9, accessStatus: "OPEN", status: "ACTIVE", ...over } });
  const batch = await mkBatch("Main");
  const mkStudent = async (name, over = {}) => {
    const user = await mk(name, "STUDENT");
    const student = await prisma.student.create({ data: { userId: user.userId, studentCode: `L-${name}-${tag}` } });
    return prisma.enrollment.create({ data: { studentId: student.studentId, batchId: batch.batchId, accessStatus: "OPEN", status: "ACTIVE", ...over } });
  };
  const seen = async (name) => {
    const r = await call("GET", "/students/live-classes", { token: await tokenFor(name) });
    assert.strictEqual(r.status, 200);
    return r.body.data;
  };
  const setLink = (liveClassUrl, token = adm, id = batch.batchId) => call("PATCH", `/batches/${id}/live-class`, { token, body: { liveClassUrl } });

  console.log("\nBatch live class link");
  const enrolled = await mkStudent("enrolled");
  await test("no link set: the student sees nothing", async () => assert.deepStrictEqual(await seen("enrolled"), []));

  await test("admins and Courses managers can set it; others cannot", async () => {
    assert.strictEqual((await setLink(ZOOM, cMgr)).status, 200);
    const saved = await setLink(ZOOM);
    assert.strictEqual(saved.body.data.liveClassUrl, ZOOM);
    assert.strictEqual((await setLink(ZOOM, eMgr)).status, 403);
    assert.strictEqual((await setLink(ZOOM, await tokenFor("enrolled"))).status, 403);
    assert.strictEqual((await setLink(ZOOM, null)).status, 401);
    assert.strictEqual((await call("GET", `/batches/${batch.batchId}`, { token: adm })).body.data.liveClassUrl, ZOOM);
  });

  await test("unsafe or broken links are refused", async () => {
    for (const bad of ["javascript:alert(1)", "http://zoom.us/j/1", "not a link", "https://a:b@zoom.us/j/1"])
      assert.strictEqual((await setLink(bad)).status, 400, bad);
    assert.strictEqual((await call("PATCH", `/batches/${batch.batchId}/live-class`, { token: adm, body: {} })).status, 400);
  });

  await test("a link can be given when the batch is created", async () => {
    const r = await call("POST", "/batches", { token: adm, body: { courseId: course.courseId, batchName: `New ${tag}`, batchType: "CORE_THEORY", capacity: 5, liveClassUrl: ZOOM } });
    assert.strictEqual(r.status, 201);
    assert.strictEqual(r.body.data.liveClassUrl, ZOOM);
  });

  await test("an enrolled student gets the link with its course and batch", async () =>
    assert.deepStrictEqual(await seen("enrolled"), [{ batchId: batch.batchId, batchName: "Main", courseId: course.courseId, courseName: course.courseName, url: ZOOM }]));

  await test("suspended, finished, closed and other students do not", async () => {
    const other = await mkBatch("Other");
    await mkStudent("suspended", { status: "SUSPENDED" });
    await mkStudent("finished", { status: "COMPLETED" });
    await mkStudent("closed", { accessStatus: "CLOSED" });
    await mkStudent("elsewhere", { batchId: other.batchId });
    for (const name of ["suspended", "finished", "closed", "elsewhere"]) assert.deepStrictEqual(await seen(name), [], name);
    assert.strictEqual((await call("GET", "/students/live-classes")).status, 401);
    assert.strictEqual((await call("GET", "/students/live-classes", { token: adm })).status, 403);
  });

  await test("an overdue instalment hides it, paying brings it back", async () => {
    const late = await mkStudent("late");
    const plan = await prisma.paymentPlan.create({ data: { courseId: course.courseId, planName: "P", totalAmount: 100, numInstallments: 1, status: "ACTIVE" } });
    const inst = await prisma.paymentInstallment.create({ data: { enrollmentId: late.enrollmentId, planId: plan.planId, installmentNo: 1, amountDue: 100, dueDate: day(-2), status: "UNPAID" } });
    assert.deepStrictEqual(await seen("late"), []);
    await prisma.paymentInstallment.update({ where: { installmentId: inst.installmentId }, data: { status: "PAID" } });
    assert.strictEqual((await seen("late")).length, 1);
  });

  await test("no other endpoint gives the link away", async () => {
    const token = await tokenFor("elsewhere");
    for (const path of ["/public/courses", `/public/courses/${course.courseId}`, "/courses", `/courses/${course.courseId}`, "/batches-list", "/students/dashboard", "/students/recordings", "/students/materials", "/students/settings/export-data"])
      for (const t of [undefined, token]) {
        const r = await call("GET", path, { token: t });
        assert.ok(r.status !== 500, `${path} ${r.status}`);
        assert.ok(!JSON.stringify(r.body ?? "").includes("zoom.us"), path);
      }
  });

  await test("without a batch link, the next scheduled class's link is used", async () => {
    assert.strictEqual((await setLink("")).body.data.liveClassUrl, null);
    const session = (n, from, liveUrl, status = "SCHEDULED") =>
      prisma.courseSession.create({ data: { batchId: batch.batchId, sessionNumber: n, scheduledStartAt: day(from), scheduledEndAt: day(from + 0.1), liveUrl, status } });
    await session(1, -3, "https://zoom.us/j/past");
    await session(2, 1, "https://zoom.us/j/cancelled", "CANCELLED");
    await session(3, 2, "https://zoom.us/j/next");
    await session(4, 5, "https://zoom.us/j/later");
    assert.strictEqual((await seen("enrolled"))[0].url, "https://zoom.us/j/next");
    await setLink(ZOOM);
    assert.strictEqual((await seen("enrolled"))[0].url, ZOOM);
  });

  await test("a batch that is no longer running shows no link", async () => {
    await prisma.batch.update({ where: { batchId: enrolled.batchId }, data: { status: "COMPLETED" } });
    assert.deepStrictEqual(await seen("enrolled"), []);
  });

  server.close();
  await prisma.$disconnect();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((error) => { console.error(error); process.exit(1); });

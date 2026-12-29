/**
 * DATABASE INTEGRATION TEST: the LMS charge, and super admin / manager access.
 *
 * Runs the real API against a throwaway local database (it refuses any other host).
 * The bank gateway and email are replaced: nothing is charged or sent.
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

const emails = [];
const emailPath = require.resolve("../src/services/email.service");
require.cache[emailPath] = {
  id: emailPath, filename: emailPath, loaded: true,
  exports: new Proxy({}, { get: (_t, name) => async (params) => { emails.push({ name, params }); return { sent: true }; } }),
};

const bcrypt = require("bcryptjs");
const prisma = require("../src/config/db");
const mpgs = require("../src/services/mpgs.service");
const app = require("../src/app");
const { courseChargeUsd, chargeFields } = require("../src/utils/lmsCharge");

const orders = new Map();
mpgs.createCheckoutSession = async (order) => { orders.set(order.orderId, order); return { sessionId: `S-${order.orderId}` }; };
mpgs.checkoutScriptUrl = () => "https://gateway.test/checkout.js";
mpgs.getOrder = async (id) => {
  const order = orders.get(id);
  return { status: "CAPTURED", isPaid: Boolean(order?.paid), isFailed: false, amount: order?.amount ?? null, currency: order?.currency ?? null };
};

const tag = crypto.randomBytes(4).toString("hex");
const PASSWORD = "Test-pass-123";
const RETURN = "https://mrcgpfasttrack.com/result";
let base;
let failed = 0;
let passed = 0;

async function test(name, fn) {
  try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
  catch (error) { failed += 1; console.error(`  ❌ ${name}\n     ${error.message}`); }
}
async function call(method, path, { token, body } = {}) {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const login = async (email, password = PASSWORD) => (await call("POST", "/auth/login", { body: { email, password } })).body.data;
const hasCharge = (value) => /lmsCharge|lms_charge/i.test(JSON.stringify(value));

const TIERS = [{ maxWeeks: 1, chargeUsd: 2 }, { maxWeeks: 13, chargeUsd: 10 }, { maxWeeks: 26, chargeUsd: 15 }, { maxWeeks: null, chargeUsd: 23 }];
const settings = (over = {}) => ({ isEnabled: true, usdToLkrRate: 300, eventChargeUsd: 2, courseTiers: TIERS, ...over });
const person = (n) => ({ firstName: "Test", lastName: n, email: `${n}-${tag}@example.test`, phone: "+94770000000" });

async function main() {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;

  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  const mk = (name, role) => prisma.user.create({ data: { fullName: name, email: `${name}-${tag}@example.test`, passwordHash, role, status: "ACTIVE" } });
  const boss = await mk("boss", "SUPER_ADMIN");
  const admin = await mk("admin", "ADMIN");
  const admin2 = await mk("admin2", "ADMIN");
  const student = await mk("student", "STUDENT");
  const course = await prisma.course.create({
    data: {
      courseName: `Six month ${tag}`, durationWeeks: 24, price: 40000, status: "ACTIVE", currencyCode: "LKR",
      deliveryOptions: { create: [{ format: "ONLINE", mode: "GROUP", price: 40000 }] },
      batches: { create: [{ batchName: `B-${tag}`, startDate: new Date(), capacity: 10, accessStatus: "OPEN", status: "ACTIVE" }] },
    },
  });
  const soon = new Date(Date.now() + 7 * 86400000);
  const event = { venue: "Online", price: 5000, currencyCode: "LKR", totalSlots: 10, status: "PUBLISHED", createdBy: admin.userId };
  const workshop = await prisma.workshop.create({ data: { ...event, title: `Workshop ${tag}`, startsAt: soon } });
  const exam = await prisma.mockExam.create({ data: { ...event, title: `Mock ${tag}`, examDate: soon } });
  const freeExam = await prisma.mockExam.create({ data: { ...event, price: 0, title: `Free ${tag}`, examDate: soon } });
  await prisma.lmsChargeSetting.deleteMany({});
  await prisma.lmsChargeSetting.create({ data: { eventChargeUsd: 2, courseTiers: TIERS } });

  const bossToken = (await login(boss.email)).accessToken;
  const adminLogin = await login(admin.email);
  const adminToken = adminLogin.accessToken;
  const register = (n) => call("POST", "/public/course-registrations", { body: { ...person(n), courseId: course.courseId, feeKey: "ONLINE_GROUP" } });
  const checkout = (ref) => call("POST", `/public/course-registrations/${ref}/checkout`, { body: { returnUrl: RETURN } });

  console.log("\nCharge rules");
  await test("3, 6 and 12 month courses and one-day courses get $10, $15, $23 and $2", () => {
    const s = settings();
    assert.deepStrictEqual([1, 12, 13, 24, 26, 48, 52, 60].map((w) => courseChargeUsd(s, w)), [2, 10, 10, 15, 15, 23, 23, 23]);
  });
  await test("free places, other currencies and a switched-off charge add nothing", () => {
    const p = { chargeUsd: 10, fee: 100, currencyCode: "LKR" };
    assert.strictEqual(chargeFields(settings(), { ...p, fee: 0 }).lmsChargeAmount, 0);
    assert.strictEqual(chargeFields(settings(), { ...p, currencyCode: "GBP" }).lmsChargeAmount, 0);
    assert.strictEqual(chargeFields(settings({ isEnabled: false }), p).lmsChargeAmount, 0);
    assert.strictEqual(chargeFields(settings({ usdToLkrRate: 301.337 }), p).lmsChargeAmount, 3013.37);
  });
  await test("nothing is charged before an exchange rate is set", async () => {
    const r = await register("early");
    assert.strictEqual(r.status, 201, JSON.stringify(r.body));
    assert.strictEqual(r.body.data.lmsCharge, null);
    assert.strictEqual(r.body.data.totalAmount, 40000);
  });

  console.log("\nSuper admin settings");
  await test("only the super admin can read or change the charge, earnings and accounts", async () => {
    const studentToken = (await login(student.email)).accessToken;
    for (const path of ["/super-admin/lms-charge", "/super-admin/lms-earnings", "/super-admin/accounts"]) {
      assert.strictEqual((await call("GET", path, { token: bossToken })).status, 200, path);
      assert.strictEqual((await call("GET", path, { token: adminToken })).status, 403, path);
      assert.strictEqual((await call("GET", path, { token: studentToken })).status, 403, path);
      assert.strictEqual((await call("GET", path)).status, 401, path);
    }
    assert.strictEqual((await call("PUT", "/super-admin/lms-charge", { token: adminToken, body: settings() })).status, 403);
  });
  await test("bad settings are refused", async () => {
    for (const bad of [{ usdToLkrRate: 0.003 }, { usdToLkrRate: "" }, { eventChargeUsd: -1 }, { eventChargeUsd: "" }, { courseTiers: [] },
      { courseTiers: [{ maxWeeks: 13, chargeUsd: 10 }] }, { courseTiers: [{ maxWeeks: 26, chargeUsd: 1 }, { maxWeeks: 13, chargeUsd: 1 }, { maxWeeks: null, chargeUsd: 1 }] }]) {
      const r = await call("PUT", "/super-admin/lms-charge", { token: bossToken, body: settings(bad) });
      assert.strictEqual(r.status, 400, JSON.stringify(bad));
    }
    assert.strictEqual((await call("PUT", "/super-admin/lms-charge", { token: bossToken, body: settings() })).status, 200);
  });

  console.log("\nCandidates");
  await test("the public catalogue shows the charge", async () => {
    const c = (await call("GET", `/public/courses/${course.courseId}`)).body.data;
    assert.deepStrictEqual(c.lmsCharge, { usd: 15, rate: 300, amount: 4500 });
    assert.strictEqual(c.deliveryOptions[0].price, 40000);
    const list = (await call("GET", "/public/workshops")).body.data;
    assert.deepStrictEqual(list.find((w) => w.workshopId === workshop.workshopId).lmsCharge, { usd: 2, rate: 300, amount: 600 });
    assert.strictEqual((await call("GET", `/public/mock-exams/${freeExam.mockExamId}`)).body.data.lmsCharge, null);
  });
  await test("someone who registered before a change reviews the new total before paying", async () => {
    const early = await prisma.courseRegistration.findFirst({ where: { email: person("early").email } });
    const r = await checkout(early.reference);
    assert.strictEqual(r.status, 409);
    assert.strictEqual(r.body.previousAmount, 40000);
    assert.strictEqual(r.body.data.totalAmount, 44500);
    assert.strictEqual((await checkout(early.reference)).status, 200);
  });
  await test("a course payment charges fee + LMS charge, and records them apart", async () => {
    const reg = (await register("buyer")).body.data;
    assert.deepStrictEqual([reg.amount, reg.lmsCharge.amount, reg.totalAmount], [40000, 4500, 44500]);
    const mail = emails.filter((e) => e.name === "sendCourseRegistrationPaymentRequest").at(-1).params;
    assert.deepStrictEqual([mail.amount, mail.lmsChargeAmount], [44500, 4500]);
    const co = await checkout(reg.reference);
    const order = orders.get(co.body.data.registration.orderId);
    assert.deepStrictEqual([order.amount, order.currency], [44500, "LKR"]);
    order.paid = true;
    const done = (await call("POST", `/public/course-registrations/${reg.reference}/verify`)).body.data;
    assert.strictEqual(done.isPaid, true);
    const row = await prisma.courseRegistration.findUnique({ where: { reference: reg.reference }, include: { payment: true } });
    assert.strictEqual(Number(row.payment.amount), 40000, "the institute's payment record excludes the charge");
  });
  await test("a payment of the fee alone is not accepted", async () => {
    const reg = (await register("short")).body.data;
    const order = orders.get((await checkout(reg.reference)).body.data.registration.orderId);
    Object.assign(order, { paid: true, amount: 40000 });
    assert.strictEqual((await call("POST", `/public/course-registrations/${reg.reference}/verify`)).body.data.isPaid, false);
  });
  for (const [label, listPath, bookPath, id] of [
    ["workshop", "/public/workshops", "/public/workshop-bookings", workshop.workshopId],
    ["mock exam", "/public/mock-exams", "/public/mock-exam-bookings", exam.mockExamId],
  ]) {
    await test(`a ${label} booking charges $2 on top`, async () => {
      const booking = (await call("POST", `${listPath}/${id}/bookings`, { body: person("buyer") })).body.data;
      assert.deepStrictEqual([booking.amount, booking.lmsCharge.amount, booking.totalAmount], [5000, 600, 5600]);
      const co = await call("POST", `${bookPath}/${booking.reference}/checkout`, { body: { returnUrl: RETURN } });
      const order = [...orders.values()].at(-1);
      assert.strictEqual(co.status, 200, JSON.stringify(co.body));
      assert.strictEqual(order.amount, 5600);
      order.paid = true;
      const done = (await call("POST", `${bookPath}/${booking.reference}/verify`)).body.data;
      assert.deepStrictEqual([done.status, done.totalAmount], ["PAID", 5600]);
    });
  }
  await test("a free event stays free", async () => {
    const booking = (await call("POST", `/public/mock-exams/${freeExam.mockExamId}/bookings`, { body: person("free") })).body.data;
    assert.deepStrictEqual([booking.status, booking.totalAmount, booking.lmsCharge], ["PAID", 0, null]);
  });

  console.log("\nWho sees what");
  await test("admin finance, dashboard, registrations and bookings show the institute's money only", async () => {
    const responses = {};
    for (const path of ["/payments", "/payments/summary", "/payments/events", "/payments/batch-summary", "/admin/dashboard", "/admin/course-registrations",
      `/admin/workshops/${workshop.workshopId}`, `/admin/workshops/${workshop.workshopId}/bookings`, `/admin/mock-exams/${exam.mockExamId}/bookings`, "/admin/settings/system"]) {
      const r = await call("GET", path, { token: adminToken });
      assert.strictEqual(r.status, 200, `${path} ${r.status}`);
      assert.ok(!hasCharge(r.body), `${path} leaks the LMS charge`);
      responses[path] = r.body.data;
    }
    assert.strictEqual(responses["/payments/events"].period.workshops.amount % 5000, 0);
    const paid = responses["/admin/course-registrations"].find((r) => r.email === person("buyer").email);
    assert.strictEqual(paid.amount, 40000);
    assert.ok(!("totalAmount" in paid));
  });
  await test("the super admin sees earnings per registration", async () => {
    const e = (await call("GET", "/super-admin/lms-earnings", { token: bossToken })).body.data;
    const mine = e.registrations.filter((r) => r.email === person("buyer").email);
    assert.deepStrictEqual(mine.map((r) => [r.kind, r.instituteAmount, r.chargeUsd, r.chargeAmount, r.totalPaid]).sort(),
      [["COURSE", 40000, 15, 4500, 44500], ["MOCK_EXAM", 5000, 2, 600, 5600], ["WORKSHOP", 5000, 2, 600, 5600]]);
    assert.strictEqual(e.total.usd, e.registrations.reduce((s, r) => s + r.chargeUsd, 0));
    const past = (await call("GET", "/super-admin/lms-earnings?endDate=2020-01-01", { token: bossToken })).body.data;
    assert.strictEqual(past.total.count, 0);
    assert.strictEqual((await call("GET", "/super-admin/lms-earnings?startDate=junk", { token: bossToken })).status, 400);
  });
  await test("later rate changes do not alter past earnings", async () => {
    await call("PUT", "/super-admin/lms-charge", { token: bossToken, body: settings({ usdToLkrRate: 330 }) });
    const e = (await call("GET", "/super-admin/lms-earnings", { token: bossToken })).body.data;
    assert.strictEqual(e.registrations.find((r) => r.kind === "COURSE" && r.email === person("buyer").email).chargeAmount, 4500);
  });

  console.log("\nManagers");
  const create = (body) => call("POST", "/super-admin/accounts", { token: bossToken, body: { fullName: "Mgr", password: PASSWORD, role: "MANAGER", ...body } });
  let manager;
  let managerToken;
  await test("the super admin creates a manager with chosen areas", async () => {
    const r = await create({ email: `mgr-${tag}@example.test`, permissions: ["EVENTS"] });
    assert.strictEqual(r.status, 201, JSON.stringify(r.body));
    assert.ok(!("passwordHash" in r.body.data));
    manager = r.body.data;
    const session = await login(manager.email);
    assert.deepStrictEqual([session.user.role, session.user.staffPermissions], ["MANAGER", ["EVENTS"]]);
    managerToken = session.accessToken;
  });
  await test("bad accounts are refused", async () => {
    const email = `x-${tag}@example.test`;
    for (const bad of [{ email, permissions: [] }, { email, permissions: ["EVERYTHING"] }, { email, permissions: ["constructor"] }, { email, role: "SUPER_ADMIN" }, { email, role: "STUDENT" }, { email: "nope", permissions: ["EVENTS"] }, { email, permissions: ["EVENTS"], password: "short" }]) {
      assert.strictEqual((await create(bad)).status, 400, JSON.stringify(bad));
    }
    assert.strictEqual((await create({ email: manager.email.toUpperCase(), permissions: ["EVENTS"] })).status, 409);
  });
  await test("a manager reaches only their areas", async () => {
    const get = async (path, method = "GET") => (await call(method, path, { token: managerToken, body: method === "GET" ? undefined : {} })).status;
    for (const path of ["/admin/workshops", "/admin/mock-exams", "/admin/settings/profile", "/courses", "/batches"]) assert.strictEqual(await get(path), 200, path);
    for (const path of ["/payments", "/PAYMENTS", "/payments/", "/payments/summary", "/payment-slips", "/admin/dashboard", "/students", "/materials", "/announcements",
      "/admin/course-registrations", "/super-admin/accounts", "/super-admin/lms-earnings", "/something-new", `/courses/${course.courseId}/question-bank`]) assert.strictEqual(await get(path), 403, path);
    for (const [method, path] of [["POST", "/courses"], ["DELETE", `/courses/${course.courseId}`], ["PATCH", "/admin/settings/system"], ["POST", "/students/register"], ["POST", "/students"]]) assert.strictEqual(await get(path, method), 403, `${method} ${path}`);
  });
  await test("changing areas, or switching the account off, works at once", async () => {
    const patch = (id, body, token = bossToken) => call("PATCH", `/super-admin/accounts/${id}`, { token, body });
    assert.strictEqual((await patch(manager.userId, { permissions: ["FINANCE"] })).status, 200);
    assert.strictEqual((await call("GET", "/payments", { token: managerToken })).status, 200);
    assert.strictEqual((await call("GET", "/admin/workshops", { token: managerToken })).status, 403);
    assert.strictEqual((await patch(manager.userId, { status: "INACTIVE" })).status, 200);
    assert.strictEqual((await call("GET", "/payments", { token: managerToken })).status, 401);
    assert.strictEqual((await call("POST", "/auth/login", { body: { email: manager.email, password: PASSWORD } })).status, 403);
    for (const id of [boss.userId, student.userId, 99999999, "abc"]) assert.strictEqual((await patch(id, { fullName: "X" })).status, 404, String(id));
    assert.strictEqual((await patch(admin.userId, { fullName: "X" }, adminToken)).status, 403);
  });
  await test("switching an admin off, or making them a manager, also works at once", async () => {
    const token = (await login(admin2.email)).accessToken;
    const patch = (body) => call("PATCH", `/super-admin/accounts/${admin2.userId}`, { token: bossToken, body });
    assert.strictEqual((await call("GET", "/payments", { token })).status, 200);
    assert.strictEqual((await patch({ role: "MANAGER", permissions: ["EVENTS"] })).status, 200);
    assert.strictEqual((await call("GET", "/payments", { token })).status, 401);
    assert.strictEqual((await patch({ role: "ADMIN" })).status, 200);
    assert.strictEqual((await call("GET", "/payments", { token })).status, 200);
    assert.strictEqual((await patch({ status: "INACTIVE" })).status, 200);
    assert.strictEqual((await call("GET", "/payments", { token })).status, 401);
    assert.strictEqual((await patch({ status: "ACTIVE" })).status, 200);
  });
  await test("two staff accounts can be signed in at the same time", async () => {
    await login(admin2.email);
    const check = await call("GET", "/auth/session-check", { token: adminToken });
    assert.strictEqual(check.body.data?.active ?? check.body.active, true, JSON.stringify(check.body));
    assert.strictEqual((await call("POST", "/auth/refresh", { body: { refreshToken: adminLogin.refreshToken } })).status, 200);
  });

  server.close();
  console.log(`\nLMS CHARGE TESTS: Passed: ${passed}, Failed: ${failed}`);
  process.exit(failed ? 1 : 0);
}
main().catch((error) => { console.error(error); process.exit(1); });

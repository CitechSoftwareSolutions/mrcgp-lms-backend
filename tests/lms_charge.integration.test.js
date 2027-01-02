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

// No request leaves the machine: tests choose what the exchange rate feed answers
const exchangeRate = require("../src/services/exchangeRate.service");
const realFetchRate = exchangeRate.fetchUsdToLkr;
let feed = null;
let feedCalls = 0;
exchangeRate.fetchUsdToLkr = async () => { feedCalls += 1; return feed; };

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
    feed = { rate: 330, date: "2026-12-29" };
    for (const path of ["/super-admin/lms-charge", "/super-admin/exchange-rate", "/super-admin/lms-earnings", "/super-admin/accounts"]) {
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
  const create = (body) => call("POST", "/super-admin/accounts", { token: bossToken, body: { fullName: "Mgr", role: "MANAGER", ...body } });
  let manager;
  let managerToken;
  await test("the super admin creates a manager with chosen areas", async () => {
    const r = await create({ email: `mgr-${tag}@example.test`, permissions: ["EVENTS"] });
    assert.strictEqual(r.status, 201, JSON.stringify(r.body));
    assert.ok(!("passwordHash" in r.body.data));
    manager = r.body.data;
    // Past the one-time password step, which resets_reminders.integration.test.js covers
    await prisma.user.update({ where: { userId: manager.userId }, data: { passwordHash, mustChangePassword: false } });
    const session = await login(manager.email);
    assert.deepStrictEqual([session.user.role, session.user.staffPermissions], ["MANAGER", ["EVENTS"]]);
    managerToken = session.accessToken;
  });
  await test("bad accounts are refused", async () => {
    const email = `x-${tag}@example.test`;
    for (const bad of [{ email, permissions: [] }, { email, permissions: ["EVERYTHING"] }, { email, permissions: ["constructor"] }, { email, role: "SUPER_ADMIN" }, { email, role: "STUDENT" }, { email: "nope", permissions: ["EVENTS"] }]) {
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

  console.log("\nAutomatic exchange rate");
  const save = (body) => call("PUT", "/super-admin/lms-charge", { token: bossToken, body: { ...settings(), usdToLkrRate: null, autoRate: true, ...body } });
  const latest = () => prisma.lmsChargeSetting.findFirst({ orderBy: { settingId: "desc" } });
  const age = async (hours) => prisma.lmsChargeSetting.update({ where: { settingId: (await latest()).settingId }, data: { rateCheckedAt: new Date(Date.now() - hours * 3600000) } });
  const shownRate = async () => (await call("GET", "/public/courses")).body.data.find((c) => c.courseId === course.courseId).lmsCharge?.rate ?? null;

  await test("an automatic rate never starts charging by itself", async () => {
    feed = { rate: 334, date: "2026-12-29" };
    await prisma.lmsChargeSetting.create({ data: { eventChargeUsd: 2, courseTiers: TIERS } });
    feedCalls = 0;
    assert.strictEqual((await latest()).autoRate, true);
    assert.strictEqual(await shownRate(), null);
    assert.strictEqual(feedCalls, 0);
  });
  await test("saving on automatic uses today's rate; with no rate available it is refused", async () => {
    feed = null;
    assert.strictEqual((await save()).status, 503);
    assert.strictEqual(await shownRate(), null);
    feed = { rate: 334.05, date: "2026-12-29" };
    const r = await save();
    assert.deepStrictEqual([r.status, r.body.data.usdToLkrRate, r.body.data.autoRate], [200, 334.05, true]);
    assert.ok(r.body.data.rateUpdatedAt);
    assert.strictEqual(await shownRate(), 334.05);
  });
  await test("the rate updates once when due, however many requests arrive", async () => {
    feed = { rate: 336.1, date: "2026-12-30" };
    feedCalls = 0;
    assert.strictEqual(await shownRate(), 334.05, "not due yet");
    assert.strictEqual(feedCalls, 0);
    await age(13);
    await Promise.all(Array.from({ length: 8 }, shownRate));
    assert.strictEqual(feedCalls, 1);
    assert.strictEqual(await shownRate(), 336.1);
  });
  await test("a failed or wildly different rate keeps the old one and tries again in an hour", async () => {
    for (const bad of [null, { rate: 3.36, date: "x" }, { rate: 500, date: "x" }]) {
      feed = bad;
      feedCalls = 0;
      await age(13);
      assert.strictEqual(await shownRate(), 336.1);
      assert.strictEqual(await shownRate(), 336.1);
      assert.strictEqual(feedCalls, 1);
      const wait = 12 * 3600000 - (Date.now() - new Date((await latest()).rateCheckedAt).getTime());
      assert.ok(wait > 55 * 60000 && wait <= 60 * 60000, String(wait));
    }
    assert.strictEqual((await save({ eventChargeUsd: 3 })).body.data.usdToLkrRate, 500, "saving accepts today's rate");
  });
  await test("with the feed down, other changes are saved on the last automatic rate", async () => {
    feed = null;
    const r = await save({ eventChargeUsd: 2 });
    assert.deepStrictEqual([r.status, r.body.data.usdToLkrRate, r.body.data.eventChargeUsd], [200, 500, 2]);
  });
  await test("a typed rate is never changed automatically", async () => {
    feed = { rate: 340, date: "x" };
    assert.strictEqual((await save({ autoRate: false, usdToLkrRate: 325 })).status, 200);
    feedCalls = 0;
    await age(48);
    assert.strictEqual(await shownRate(), 325);
    assert.strictEqual(feedCalls, 0);
    for (const bad of [null, "", 0.003, 334000]) assert.strictEqual((await save({ autoRate: false, usdToLkrRate: bad })).status, 400, String(bad));
  });
  await test("only a usable, recent answer from the feed is accepted, and the mirror is tried", async () => {
    const realFetch = global.fetch;
    const today = new Date().toISOString().slice(0, 10);
    const answers = (...list) => { global.fetch = async () => { const a = list.shift(); if (a instanceof Error) throw a; return { ok: true, json: async () => a }; }; };
    try {
      answers(new Error("down"), { date: today, usd: { lkr: 334.0524 } });
      assert.deepStrictEqual(await realFetchRate(), { rate: 334.05, date: today });
      for (const bad of [{ date: today, usd: { lkr: 0.003 } }, { date: today, usd: {} }, { date: "2020-01-01", usd: { lkr: 334 } }, { usd: { lkr: 334 } }, null]) {
        answers(bad, bad);
        assert.strictEqual(await realFetchRate(), null, JSON.stringify(bad));
      }
    } finally { global.fetch = realFetch; }
  });

  console.log("\nDashboards");
  await test("only the super admin is sent the system charges; they match the earnings page", async () => {
    const dash = async (token) => (await call("GET", "/admin/dashboard?timeRange=month", { token })).body.data;
    const [bossDash, adminDash] = await Promise.all([dash(bossToken), dash(adminToken)]);
    const earned = (await call("GET", "/super-admin/lms-earnings", { token: bossToken })).body.data.total;
    assert.ok(earned.count > 0);
    assert.deepStrictEqual(bossDash.overview.systemCharges.total, earned);
    assert.deepStrictEqual(bossDash.overview.systemCharges.period, earned);
    assert.ok(!hasCharge(adminDash) && !/systemCharges/.test(JSON.stringify(adminDash)));
    const { systemCharges, ...rest } = bossDash.overview;
    assert.deepStrictEqual(rest, adminDash.overview);
    // The institute's figures leave the charge out
    const paid = await prisma.payment.aggregate({ where: { status: "SUCCESS" }, _sum: { amount: true } });
    assert.strictEqual(rest.revenue.courses.total, Number(paid._sum.amount));
  });
  await test("registrations today count Sri Lanka's day; overdue students are counted once each", async () => {
    const get = async () => (await call("GET", "/admin/dashboard", { token: adminToken })).body.data.overview;
    const before = await get();
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo" }).format(new Date());
    const start = new Date(`${day}T00:00:00+05:30`);
    const book = (createdAt, over) => prisma.workshopBooking.create({ data: { workshopId: workshop.workshopId, ...person(`d${crypto.randomBytes(3).toString("hex")}`), amount: 5000, currencyCode: "LKR", source: "WEBSITE", createdAt, ...over } });
    await book(new Date(start.getTime() + 1000), { status: "PENDING" });
    await book(new Date(start.getTime() - 1000), { status: "PENDING" });
    const owing = await prisma.student.create({ data: { studentCode: `S-${tag}`, user: { connect: { userId: student.userId } } } });
    const batch = await prisma.batch.findFirst({ where: { courseId: course.courseId } });
    const enrollment = await prisma.enrollment.create({ data: { studentId: owing.studentId, batchId: batch.batchId, accessStatus: "OPEN", status: "ACTIVE" } });
    const plan = await prisma.paymentPlan.create({ data: { courseId: course.courseId, planName: `P-${tag}`, totalAmount: 2000, numInstallments: 2, status: "ACTIVE" } });
    for (const no of [1, 2]) await prisma.paymentInstallment.create({ data: { planId: plan.planId, enrollmentId: enrollment.enrollmentId, installmentNo: no, amountDue: 1000, dueDate: new Date(Date.now() - no * 86400000), status: "UNPAID" } });
    const after = await get();
    assert.strictEqual(after.registrationsToday.workshops.registered - before.registrationsToday.workshops.registered, 1);
    assert.deepStrictEqual([after.overdue.students - before.overdue.students, after.overdue.installments - before.overdue.installments, after.overdue.amount - before.overdue.amount], [1, 2, 2000]);
  });

  console.log("\nStudents added by staff");
  await call("PUT", "/super-admin/lms-charge", { token: bossToken, body: settings() });
  const mkCourse = (name, over = {}) => prisma.course.create({
    data: { courseName: `${name} ${tag}`, durationWeeks: 24, price: 40000, status: "ACTIVE", currencyCode: "LKR", ...over,
      batches: { create: [1, 2].map((n) => ({ batchName: `${name}${n}-${tag}`, startDate: new Date(), capacity: 10, accessStatus: "OPEN", status: "ACTIVE" })) } },
    include: { batches: true },
  });
  const long = await mkCourse("Long");
  const short = await mkCourse("Short", { durationWeeks: 12 });
  const free = await mkCourse("Free", { price: 0, isFree: true });
  const mkStudent = async (n) => {
    const u = await mk(n, "STUDENT");
    return prisma.student.create({ data: { studentCode: `${n}-${tag}`, userId: u.userId } });
  };
  const earnings = async () => (await call("GET", "/super-admin/lms-earnings", { token: bossToken })).body.data;
  const staffRows = async (studentCode) => {
    const email = `${studentCode}@example.test`;
    return (await earnings()).registrations.filter((r) => r.source === "STAFF" && r.email === email);
  };
  const assign = (s, batch, token = adminToken) => call("POST", `/students/${s.studentId}/batches`, { token, body: { batchId: batch.batchId } });
  const add = (n, body, token = adminToken) => call("POST", "/students/register", { token, body: { fullName: `Added ${n}`, email: `${n}-${tag}@example.test`, password: PASSWORD, ...body } });

  await test("adding a new student to a course records the charge, and the admin is not told", async () => {
    const r = await add("new", { batchId: long.batches[0].batchId });
    assert.strictEqual(r.status, 201, JSON.stringify(r.body));
    assert.ok(!hasCharge(r.body));
    const [row, ...more] = await staffRows(`new-${tag}`);
    assert.strictEqual(more.length, 0);
    assert.deepStrictEqual([row.chargeUsd, row.chargeAmount, row.instituteAmount, row.totalPaid, row.addedBy, row.stillEnrolled, row.durationWeeks], [15, 4500, 40000, null, "admin", true, 24]);
  });
  await test("an individual place is charged; someone registering themselves is not", async () => {
    assert.strictEqual((await add("solo", { courseId: short.courseId })).status, 201);
    assert.deepStrictEqual((await staffRows(`solo-${tag}`)).map((r) => r.chargeUsd), [10]);
    assert.strictEqual((await call("POST", "/students/register", { body: { fullName: "Self", email: `self-${tag}@example.test`, password: PASSWORD, batchId: long.batches[0].batchId } })).status, 201);
    assert.deepStrictEqual(await staffRows(`self-${tag}`), []);
  });
  await test("free courses and scholarships are not charged", async () => {
    const s = await mkStudent("nofee");
    assert.strictEqual((await assign(s, free.batches[0])).status, 201);
    assert.deepStrictEqual(await staffRows(s.studentCode), []);
    const r = await add("waived", { batchId: long.batches[0].batchId, paymentPlan: { type: "FREE" } });
    assert.strictEqual(r.status, 201, JSON.stringify(r.body));
    assert.strictEqual(await prisma.payment.count({ where: { paymentMethod: "SCHOLARSHIP_WAIVER", enrollment: { student: { user: { email: `waived-${tag}@example.test` } } } } }), 1);
    assert.deepStrictEqual(await staffRows(`waived-${tag}`), []);
  });
  await test("all three ways of adding an existing student are charged, once per course", async () => {
    const [a, b, c] = [await mkStudent("sa"), await mkStudent("sb"), await mkStudent("sc")];
    assert.strictEqual((await assign(a, long.batches[0])).status, 201);
    assert.strictEqual((await call("POST", `/batches/${long.batches[0].batchId}/students`, { token: adminToken, body: { studentId: b.studentId } })).status, 201);
    const bulk = await call("POST", "/students/batches/bulk-assign", { token: adminToken, body: { batchId: long.batches[1].batchId, studentIds: [a.studentId, b.studentId, c.studentId] } });
    assert.strictEqual(bulk.status, 201, JSON.stringify(bulk.body));
    for (const s of [a, b, c]) assert.deepStrictEqual((await staffRows(s.studentCode)).map((r) => r.chargeUsd), [15], s.studentCode);
  });
  await test("someone who paid online for the course is not charged again", async () => {
    const user = await prisma.user.findUnique({ where: { email: person("buyer").email }, include: { student: true } });
    const second = await prisma.batch.create({ data: { courseId: course.courseId, batchName: `X-${tag}`, startDate: new Date(), capacity: 5, accessStatus: "OPEN", status: "ACTIVE" } });
    assert.strictEqual((await assign(user.student, second)).status, 201);
    assert.deepStrictEqual(await staffRows(user.email.split("@")[0]), []);
  });
  await test("paying online after staff added them replaces the staff charge", async () => {
    const reg = (await register("later")).body.data;
    const s = await mkStudent("later");
    const batch = await prisma.batch.findFirst({ where: { courseId: course.courseId } });
    assert.strictEqual((await assign(s, batch)).status, 201);
    assert.strictEqual((await staffRows(s.studentCode)).length, 1);
    let co = await checkout(reg.reference);
    if (co.status === 409) co = await checkout(reg.reference);
    orders.get(co.body.data.registration.orderId).paid = true;
    assert.strictEqual((await call("POST", `/public/course-registrations/${reg.reference}/verify`)).body.data.isPaid, true);
    const mine = (await earnings()).registrations.filter((r) => r.email === person("later").email);
    assert.deepStrictEqual(mine.map((r) => r.source), ["ONLINE"]);
  });
  await test("moving batch keeps the charge; moving course changes it instead of adding one", async () => {
    const s = await mkStudent("mover");
    await assign(s, long.batches[0]);
    const before = (await staffRows(s.studentCode))[0];
    const move = (from, to) => call("POST", `/students/${s.studentId}/batches/transfer`, { token: adminToken, body: { fromBatchId: from.batchId, toBatchId: to.batchId } });
    assert.strictEqual((await move(long.batches[0], long.batches[1])).status, 200);
    assert.deepStrictEqual((await staffRows(s.studentCode)).map((r) => r.chargeId), [before.chargeId]);
    assert.strictEqual((await move(long.batches[1], short.batches[0])).status, 200);
    assert.deepStrictEqual((await staffRows(s.studentCode)).map((r) => [r.chargeUsd, r.paidAt]), [[10, before.paidAt]]);
  });
  await test("removing the student keeps the charge until the super admin cancels it; adding again charges again", async () => {
    const s = await mkStudent("gone");
    await assign(s, long.batches[0]);
    await call("DELETE", `/students/${s.studentId}/batches/${long.batches[0].batchId}`, { token: adminToken, body: {} });
    await prisma.enrollment.deleteMany({ where: { studentId: s.studentId } });
    const [row] = await staffRows(s.studentCode);
    assert.strictEqual(row.stillEnrolled, false);
    const cancel = (id, token = bossToken) => call("DELETE", `/super-admin/lms-earnings/staff/${id}`, { token });
    assert.strictEqual((await cancel(row.chargeId, adminToken)).status, 403);
    assert.strictEqual((await cancel(row.chargeId)).status, 200);
    for (const id of [row.chargeId, 99999999, "abc"]) assert.strictEqual((await cancel(id)).status, 404);
    assert.deepStrictEqual(await staffRows(s.studentCode), []);
    await assign(s, long.batches[0]);
    assert.strictEqual((await staffRows(s.studentCode)).length, 1);
  });
  await test("nothing is recorded while the charge is switched off", async () => {
    await call("PUT", "/super-admin/lms-charge", { token: bossToken, body: settings({ isEnabled: false }) });
    const s = await mkStudent("off");
    assert.strictEqual((await assign(s, long.batches[0])).status, 201);
    assert.deepStrictEqual(await staffRows(s.studentCode), []);
    await call("PUT", "/super-admin/lms-charge", { token: bossToken, body: settings() });
  });
  await test("the dashboard total includes staff additions for the super admin only", async () => {
    const dash = async (token) => (await call("GET", "/admin/dashboard?timeRange=month", { token })).body.data.overview;
    const e = await earnings();
    const mine = (await dash(bossToken)).systemCharges;
    assert.deepStrictEqual([mine.total, mine.period, mine.addedByStaff], [e.total, e.total, e.addedByStaff]);
    assert.ok(e.addedByStaff.count >= 7 && e.addedByStaff.count < e.total.count);
    for (const path of ["/admin/dashboard", "/students", "/payments", "/batches"]) {
      const r = await call("GET", path, { token: adminToken });
      assert.strictEqual(r.status, 200, path);
      assert.ok(!hasCharge(r.body) && !/systemCharges|manualEnrollmentCharge/.test(JSON.stringify(r.body)), path);
    }
  });

  console.log("\nMarking as paid");
  const receive = (chargeIds, received = true, token = bossToken) => call("PUT", "/super-admin/lms-earnings/staff/received", { token, body: { chargeIds, received } });
  await test("LMS charges can be marked received and back, by the super admin only", async () => {
    const [a, b] = [await mkStudent("rca"), await mkStudent("rcb")];
    for (const s of [a, b]) await assign(s, long.batches[0]);
    const ids = [(await staffRows(a.studentCode))[0].chargeId, (await staffRows(b.studentCode))[0].chargeId];
    const before = await earnings();
    assert.strictEqual((await receive(ids, true, adminToken)).status, 403);
    assert.deepStrictEqual((await receive(ids)).body.data, { updated: 2 });
    assert.deepStrictEqual((await receive(ids)).body.data, { updated: 0 });
    const after = await earnings();
    assert.deepStrictEqual([after.staffReceived.usd - before.staffReceived.usd, before.staffOwed.usd - after.staffOwed.usd], [30, 30]);
    assert.deepStrictEqual([after.total, after.addedByStaff], [before.total, before.addedByStaff]);
    const overview = (await call("GET", "/admin/dashboard?timeRange=month", { token: bossToken })).body.data.overview;
    assert.deepStrictEqual(overview.systemCharges.staffOwed, after.staffOwed);
    assert.strictEqual((await call("DELETE", `/super-admin/lms-earnings/staff/${ids[0]}`, { token: bossToken })).status, 404);
    await receive([ids[0]], false);
    assert.strictEqual((await staffRows(a.studentCode))[0].receivedAt, null);
    for (const bad of [[], ["x"], null]) assert.strictEqual((await receive(bad)).status, 400);
  });
  await test("a received charge keeps its amount when the student changes course, and is not charged twice", async () => {
    const s = await mkStudent("rcmove");
    await assign(s, long.batches[0]);
    const [row] = await staffRows(s.studentCode);
    await receive([row.chargeId]);
    const r = await call("POST", `/students/${s.studentId}/batches/transfer`, { token: adminToken, body: { fromBatchId: long.batches[0].batchId, toBatchId: short.batches[0].batchId } });
    assert.strictEqual(r.status, 200);
    await assign(s, short.batches[1]);
    const rows = await staffRows(s.studentCode);
    assert.deepStrictEqual(rows.map((x) => [x.chargeId, x.chargeUsd, x.durationWeeks, Boolean(x.receivedAt)]), [[row.chargeId, 15, 12, true]]);
  });

  const balances = async (s, token = adminToken) => (await call("GET", `/payments/students/${s.studentId}/balances`, { token })).body.data;
  const markPaid = (enrollmentId, body = {}, token = adminToken) => call("POST", `/payments/enrollments/${enrollmentId}/mark-paid`, { token, body: { paymentMethod: "Cash", ...body } });
  const undo = (id, token = adminToken) => call("POST", `/payments/${id}/undo`, { token });
  const revenue = async () => (await call("GET", "/admin/dashboard?timeRange=month", { token: adminToken })).body.data.overview.revenue.courses.total;
  await prisma.batch.update({ where: { batchId: long.batches[0].batchId }, data: { capacity: 100 } });
  const owing = async (n) => { const s = await mkStudent(n); assert.strictEqual((await assign(s, long.batches[0])).status, 201); return { s, e: (await balances(s)).enrollments[0] }; };

  await test("a full course fee can be marked paid once, counts as revenue, and can be undone", async () => {
    const { s, e } = await owing("cash");
    assert.deepStrictEqual([e.balance, e.unpaidInstallments, e.blockedReason], [40000, [], null]);
    const start = await revenue();
    const results = await Promise.all([1, 2].map(() => markPaid(e.enrollmentId, { expectedAmount: 40000 })));
    assert.deepStrictEqual(results.map((r) => r.status).sort(), [201, 409]);
    const ok = results.find((r) => r.status === 201).body;
    assert.ok(!hasCharge(ok));
    assert.strictEqual((await revenue()) - start, 40000);
    const after = await balances(s);
    assert.ok(!hasCharge(after));
    assert.deepStrictEqual([after.enrollments[0].balance, after.recordedPayments], [0, [{ paymentId: ok.data.paymentId, recordedBy: "admin" }]]);
    assert.strictEqual((await undo(ok.data.paymentId)).status, 200);
    assert.strictEqual((await undo(ok.data.paymentId)).status, 409);
    assert.deepStrictEqual([await revenue(), (await balances(s)).enrollments[0].balance], [start, 40000]);
  });
  await test("one installment or the rest can be marked paid, which clears the overdue list and the lock", async () => {
    const { s, e } = await owing("plan");
    const plan = await prisma.paymentPlan.create({ data: { courseId: long.courseId, planName: "P", totalAmount: 40000, numInstallments: 3, status: "ACTIVE" } });
    await prisma.paymentInstallment.createMany({ data: [-5, -1, 30].map((d, i) => ({ enrollmentId: e.enrollmentId, planId: plan.planId, installmentNo: i + 1, dueDate: new Date(Date.now() + d * 864e5), amountDue: [10000, 10000, 20000][i], status: "UNPAID" })) });
    const { evaluateStudentAccess } = require("../src/services/paymentAccess.service");
    const overdue = async () => (await call("GET", `/payments/overdue?search=${s.studentCode}`, { token: adminToken })).body.pagination.total;
    const locked = async () => (await evaluateStudentAccess(s.studentId)).hasOverduePayment;
    assert.deepStrictEqual([await overdue(), await locked()], [2, true]);
    const first = (await balances(s)).enrollments[0].unpaidInstallments[0];
    const body = { installmentId: first.installmentId, expectedAmount: 10000, paymentMethod: "Bank Transfer", reference: `REF-${tag}` };
    const one = await markPaid(e.enrollmentId, body);
    assert.strictEqual(one.status, 201, JSON.stringify(one.body));
    assert.strictEqual((await markPaid(e.enrollmentId, body)).status, 409);
    assert.strictEqual(await overdue(), 1);
    const rest = await markPaid(e.enrollmentId, { expectedAmount: 30000 });
    assert.deepStrictEqual([rest.status, rest.body.data.installmentsPaid, await overdue(), await locked()], [201, 2, 0, false]);
    await undo(rest.body.data.paymentId);
    await undo(one.body.data.paymentId);
    assert.deepStrictEqual([await overdue(), (await balances(s)).enrollments[0].balance], [2, 40000]);
    assert.strictEqual((await markPaid(e.enrollmentId, body)).status, 201, "the reference can be used again after undoing");
    const other = await owing("dupref");
    assert.strictEqual((await markPaid(other.e.enrollmentId, { expectedAmount: 40000, reference: `REF-${tag}` })).status, 409);
  });
  await test("a waiting bank slip blocks it; an abandoned online attempt does not", async () => {
    const { s, e } = await owing("slip");
    const pend = (paymentMethod, paidAt) => prisma.payment.create({ data: { enrollmentId: e.enrollmentId, amount: 40000, paymentMethod, transactionRef: crypto.randomUUID(), status: "PENDING", paidAt } });
    const slip = await pend("Bank Transfer", new Date(Date.now() - 864e5));
    assert.ok((await balances(s)).enrollments[0].blockedReason);
    assert.strictEqual((await markPaid(e.enrollmentId, { expectedAmount: 40000 })).status, 409);
    await prisma.payment.delete({ where: { paymentId: slip.paymentId } });
    const online = await pend("Online", new Date());
    assert.strictEqual((await markPaid(e.enrollmentId, { expectedAmount: 40000 })).status, 409);
    await prisma.payment.update({ where: { paymentId: online.paymentId }, data: { paidAt: new Date(Date.now() - 36e5) } });
    assert.strictEqual((await markPaid(e.enrollmentId, { expectedAmount: 40000 })).status, 201);
    assert.strictEqual((await prisma.payment.findUnique({ where: { paymentId: online.paymentId } })).status, "FAILED");
    assert.strictEqual((await undo(online.paymentId)).status, 404, "only recorded payments can be undone");
  });
  await test("bad input is refused, and an earlier payment date is kept", async () => {
    const { s, e } = await owing("input");
    const cases = [{}, { expectedAmount: 40000, paymentMethod: "Gold" }, { expectedAmount: 40000, paidOn: "2999-01-01" }, { expectedAmount: 40000, paidOn: "2026-02-31" }];
    for (const body of cases) assert.strictEqual((await markPaid(e.enrollmentId, body)).status, 400, JSON.stringify(body));
    assert.strictEqual((await markPaid(e.enrollmentId, { expectedAmount: 1 })).status, 409);
    assert.strictEqual((await markPaid(99999999, { expectedAmount: 1 })).status, 404);
    const r = await markPaid(e.enrollmentId, { expectedAmount: 40000, paidOn: "2026-06-01" });
    assert.deepStrictEqual([r.status, r.body.data.paidAt], [201, "2026-06-01T06:30:00.000Z"]);
    const studentToken = (await login(`${s.studentCode}@example.test`)).accessToken;
    assert.strictEqual((await undo(r.body.data.paymentId, studentToken)).status, 403);
  });
  await test("an offer price is kept when the student paid during the offer, and released by undo", async () => {
    const { s, e } = await owing("offer");
    const offer = await prisma.courseOffer.create({ data: { courseId: long.courseId, label: "O", startsAt: new Date("2026-06-01"), endsAt: new Date("2026-07-01"), createdBy: admin.userId } });
    await prisma.enrollment.update({ where: { enrollmentId: e.enrollmentId }, data: { listPrice: 40000, offerPrice: 30000, courseOfferId: offer.offerId } });
    const r = await markPaid(e.enrollmentId, { expectedAmount: 30000, paidOn: "2026-06-10" });
    assert.strictEqual(r.status, 201, JSON.stringify(r.body));
    assert.strictEqual((await balances(s)).enrollments[0].balance, 0);
    await undo(r.body.data.paymentId);
    assert.strictEqual((await balances(s)).enrollments[0].balance, 40000);
  });
  await test("managers need the Payments area", async () => {
    const { s, e } = await owing("mgrfee");
    const as = async (n, staffPermissions) => {
      const u = await mk(n, "MANAGER");
      await prisma.user.update({ where: { userId: u.userId }, data: { staffPermissions } });
      return (await login(u.email)).accessToken;
    };
    const no = await as("mgrno", ["STUDENTS"]);
    const yes = await as("mgryes", ["FINANCE"]);
    assert.strictEqual((await markPaid(e.enrollmentId, { expectedAmount: 40000 }, no)).status, 403);
    assert.strictEqual((await receive([1], true, yes)).status, 403);
    const r = await markPaid(e.enrollmentId, { expectedAmount: 40000 }, yes);
    assert.strictEqual(r.status, 201);
    assert.ok(!hasCharge(await balances(s, yes)));
    assert.strictEqual((await undo(r.body.data.paymentId, yes)).status, 200);
  });

  server.close();
  console.log(`\nLMS CHARGE TESTS: Passed: ${passed}, Failed: ${failed}`);
  process.exit(failed ? 1 : 0);
}
main().catch((error) => { console.error(error); process.exit(1); });

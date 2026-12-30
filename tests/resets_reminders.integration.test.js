/**
 * DATABASE INTEGRATION TEST: password resets by staff (with an emailed code), staff accounts
 * created with a one-time password, unpaid registrations and payment reminders.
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

let emails = [];
let mailWorks = true;
const emailPath = require.resolve("../src/services/email.service");
require.cache[emailPath] = {
  id: emailPath, filename: emailPath, loaded: true,
  exports: new Proxy({}, {
    get: (_t, name) => async (params) => {
      if (!mailWorks) return { sent: false, error: "mail server down" };
      emails.push({ name, params });
      return { sent: true };
    },
  }),
};

const bcrypt = require("bcryptjs");
const prisma = require("../src/config/db");
const mpgs = require("../src/services/mpgs.service");
const app = require("../src/app");

const orders = new Map();
let bankDown = false;
mpgs.getOrder = async (id) => {
  if (bankDown) throw new Error("bank unreachable");
  const o = orders.get(id);
  return { status: "X", isPaid: Boolean(o), isFailed: false, amount: o?.amount ?? null, currency: "LKR" };
};

const tag = crypto.randomBytes(4).toString("hex");
const PASSWORD = "Test-pass-123";
let base;
let failed = 0;
let passed = 0;
async function test(name, fn) {
  try { emails = []; mailWorks = true; bankDown = false; await fn(); passed += 1; console.log(`  ✅ ${name}`); }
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
const signIn = (email, password = PASSWORD) => call("POST", "/auth/login", { body: { email, password } });
const tokenFor = async (email) => (await signIn(email)).body.data.accessToken;
const mail = (name) => emails.filter((e) => e.name === name).map((e) => e.params);
/** Pretend the last code was sent over a minute ago */
const ageCode = (email) => prisma.passwordResetOtp.updateMany({ where: { email }, data: { createdAt: new Date(Date.now() - 61000) } });

async function main() {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;

  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  const at = (n) => `${n}-${tag}@example.test`;
  const mk = (name, role, over = {}) =>
    prisma.user.create({ data: { fullName: name, email: at(name), passwordHash, role, status: "ACTIVE", ...over } });
  const mkStudent = async (name, over) => {
    const user = await mk(name, "STUDENT", over);
    const student = await prisma.student.create({ data: { userId: user.userId, studentCode: `S-${name}-${tag}` } });
    return { ...user, studentId: student.studentId, studentCode: student.studentCode };
  };
  await mk("boss", "SUPER_ADMIN");
  const admin = await mk("admin", "ADMIN");
  await mk("studentsmgr", "MANAGER", { staffPermissions: ["STUDENTS"] });
  await mk("eventsmgr", "MANAGER", { staffPermissions: ["EVENTS"] });
  const [boss, adm, sMgr, eMgr] = await Promise.all(["boss", "admin", "studentsmgr", "eventsmgr"].map((n) => tokenFor(at(n))));
  const reset = (id, token, body) => call("POST", `/students/${id}/reset-password`, { token, body });
  const finish = (email, currentPassword, newPassword, otp) =>
    call("POST", "/auth/first-time-password", { body: { email, currentPassword, newPassword, otp } });

  console.log("\nPassword resets by staff");
  await test("super admin, admin and a Students manager can reset; others cannot", async () => {
    const s = await mkStudent("who");
    for (const token of [boss, adm, sMgr]) assert.strictEqual((await reset(s.studentId, token)).status, 200);
    assert.strictEqual((await reset(s.studentId, eMgr)).status, 403);
    assert.strictEqual((await reset(s.studentId)).status, 401);
    const other = await mkStudent("nosy");
    assert.strictEqual((await reset(s.studentId, await tokenFor(other.email))).status, 403);
    assert.strictEqual((await reset(99999999, adm)).status, 404);
    assert.strictEqual((await reset("abc", adm)).status, 400);
  });
  await test("the whole reset: emailed password, emailed code, own password", async () => {
    const s = await mkStudent("full");
    const before = (await signIn(s.email)).body.data;
    const r = await reset(s.studentId, adm);
    const [sent] = mail("sendOneTimePasswordEmail");
    assert.strictEqual(sent.to, s.email);
    assert.strictEqual(sent.studentCode, s.studentCode);
    assert.ok(!JSON.stringify(r.body).includes(sent.password), "staff must not see the password");
    // The old password and the old session are dead
    assert.strictEqual((await signIn(s.email)).status, 401);
    assert.strictEqual((await call("POST", "/auth/refresh", { body: { refreshToken: before.refreshToken } })).status, 401);
    // Signing in gives no session, only a code by email
    const step = await signIn(s.email, sent.password);
    assert.deepStrictEqual(step.body.data, { passwordChangeRequired: true, email: s.email });
    const [{ otpCode, to }] = mail("sendPasswordResetOtpEmail");
    assert.strictEqual(to, s.email);
    assert.ok(!JSON.stringify(step.body).includes(otpCode));
    // Without the right code nothing changes
    const wrong = otpCode === "111111" ? "222222" : "111111";
    for (const otp of [undefined, "", "12", wrong]) assert.strictEqual((await finish(s.email, sent.password, "My-own-pass-1", otp)).status, 400, String(otp));
    assert.strictEqual((await finish(s.email, "not-it-at-all", "My-own-pass-1", otpCode)).status, 401);
    assert.strictEqual((await finish(s.email, sent.password, sent.password, otpCode)).status, 400);
    const done = await finish(s.email, sent.password, "My-own-pass-1", otpCode);
    assert.strictEqual(done.status, 200, JSON.stringify(done.body));
    assert.ok(done.body.data.accessToken);
    // Afterwards it is an ordinary login, and the code is used up
    assert.ok((await signIn(s.email, "My-own-pass-1")).body.data.accessToken);
    assert.strictEqual((await signIn(s.email, sent.password)).status, 401);
    assert.strictEqual(await prisma.passwordResetOtp.count({ where: { email: s.email } }), 0);
  });
  await test("five wrong codes block it, and a new code is only sent after a minute", async () => {
    const s = await mkStudent("guess");
    await reset(s.studentId, adm);
    const { password } = mail("sendOneTimePasswordEmail")[0];
    await signIn(s.email, password);
    await signIn(s.email, password);
    assert.strictEqual(mail("sendPasswordResetOtpEmail").length, 1);
    const { otpCode } = mail("sendPasswordResetOtpEmail")[0];
    const wrong = otpCode === "111111" ? "222222" : "111111";
    await Promise.all(Array.from({ length: 8 }, () => finish(s.email, password, "My-own-pass-1", wrong)));
    assert.strictEqual((await finish(s.email, password, "My-own-pass-1", otpCode)).status, 400);
    await signIn(s.email, password);
    assert.strictEqual(mail("sendPasswordResetOtpEmail").length, 1);
    await ageCode(s.email);
    await signIn(s.email, password);
    const codes = mail("sendPasswordResetOtpEmail");
    assert.strictEqual(codes.length, 2);
    assert.strictEqual((await finish(s.email, password, "My-own-pass-1", codes[1].otpCode)).status, 200);
  });
  await test("a switched-off login is only reset together with switching it on", async () => {
    const s = await mkStudent("off", { status: "INACTIVE" });
    assert.strictEqual((await reset(s.studentId, adm)).status, 409);
    assert.strictEqual((await reset(s.studentId, adm, { enableLogin: true })).status, 200);
    const { password } = mail("sendOneTimePasswordEmail")[0];
    assert.strictEqual((await signIn(s.email, password)).body.data.passwordChangeRequired, true);
  });
  await test("if the email fails, the old password still works and nothing else changes", async () => {
    const s = await mkStudent("nomail", { status: "INACTIVE" });
    mailWorks = false;
    assert.strictEqual((await reset(s.studentId, adm, { enableLogin: true })).status, 502);
    const u = await prisma.user.findUnique({ where: { userId: s.userId } });
    assert.deepStrictEqual([u.passwordHash, u.status, u.mustChangePassword], [passwordHash, "INACTIVE", false]);
  });
  await test("a code that could not be emailed is reported, and can be asked for again at once", async () => {
    const s = await mkStudent("nocode");
    await reset(s.studentId, adm);
    const { password } = mail("sendOneTimePasswordEmail")[0];
    mailWorks = false;
    assert.strictEqual((await signIn(s.email, password)).status, 502);
    mailWorks = true;
    assert.strictEqual((await signIn(s.email, password)).status, 200);
    assert.strictEqual(mail("sendPasswordResetOtpEmail").length, 1);
  });
  await test("forgot password still works by emailed code, for a reset account too", async () => {
    const s = await mkStudent("forgot");
    await reset(s.studentId, adm);
    await call("POST", "/auth/forgot-password", { body: { email: s.email } });
    const { otpCode } = mail("sendPasswordResetOtpEmail")[0];
    const { resetToken } = (await call("POST", "/auth/verify-otp", { body: { email: s.email, otp: otpCode } })).body;
    assert.strictEqual((await call("POST", "/auth/reset-password", { body: { token: resetToken, newPassword: "Forgot-pass-1" } })).status, 200);
    assert.ok((await signIn(s.email, "Forgot-pass-1")).body.data.accessToken);
    const unknown = await call("POST", "/auth/forgot-password", { body: { email: at("nobody") } });
    assert.strictEqual(unknown.status, 200);
    assert.strictEqual(mail("sendPasswordResetOtpEmail").length, 1);
  });
  await test("the ordinary first login from the welcome email is unchanged", async () => {
    const s = await mkStudent("welcome");
    assert.ok((await finish(s.email, PASSWORD, "Welcome-pass-1")).body.data.accessToken);
  });

  console.log("\nStaff accounts");
  await test("a new manager is emailed a username and one-time password, then needs the code", async () => {
    const r = await call("POST", "/super-admin/accounts", { token: boss, body: { fullName: "New Mgr", email: at("newmgr"), role: "MANAGER", permissions: ["STUDENTS"], password: "ignored-pass-1" } });
    assert.strictEqual(r.status, 201, JSON.stringify(r.body));
    assert.strictEqual(r.body.data.emailSent, true);
    const [sent] = mail("sendOneTimePasswordEmail");
    assert.deepStrictEqual([sent.to, sent.isNew, sent.roleLabel], [at("newmgr"), true, "Manager"]);
    assert.ok(!JSON.stringify(r.body).includes(sent.password));
    assert.strictEqual((await signIn(at("newmgr"), "ignored-pass-1")).status, 401);
    await signIn(at("newmgr"), sent.password);
    const { otpCode } = mail("sendPasswordResetOtpEmail")[0];
    const done = await finish(at("newmgr"), sent.password, "Manager-pass-1", otpCode);
    assert.strictEqual(done.status, 200);
    // ...and can change it again in Settings
    const change = await call("PATCH", "/admin/settings/security/password", { token: done.body.data.accessToken, body: { currentPassword: "Manager-pass-1", newPassword: "Manager-pass-2", confirmPassword: "Manager-pass-2" } });
    assert.strictEqual(change.status, 200, JSON.stringify(change.body));
    assert.ok((await signIn(at("newmgr"), "Manager-pass-2")).body.data.accessToken);
  });
  await test("the super admin can reset staff, but not through the wrong door", async () => {
    const path = (id) => `/super-admin/accounts/${id}/reset-password`;
    assert.strictEqual((await call("POST", path(admin.userId), { token: adm })).status, 403);
    const s = await mkStudent("notstaff");
    const owner = await prisma.user.findUnique({ where: { email: at("boss") } });
    for (const id of [s.userId, owner.userId]) assert.strictEqual((await call("POST", path(id), { token: boss })).status, 404);
    const target = await mk("resetme", "ADMIN");
    assert.strictEqual((await call("POST", path(target.userId), { token: boss })).status, 200);
    assert.strictEqual(mail("sendOneTimePasswordEmail")[0].roleLabel, "Admin");
  });
  await test("an account whose email failed is kept and says so", async () => {
    mailWorks = false;
    const r = await call("POST", "/super-admin/accounts", { token: boss, body: { fullName: "No Mail", email: at("nomailstaff"), role: "ADMIN" } });
    assert.deepStrictEqual([r.status, r.body.data.emailSent], [201, false]);
  });

  // ── Unpaid registrations ──
  const course = await prisma.course.create({
    data: {
      courseName: `Course ${tag}`, durationWeeks: 24, price: 40000, status: "ACTIVE", currencyCode: "LKR",
      deliveryOptions: { create: [{ format: "ONLINE", mode: "GROUP", price: 40000 }] },
      batches: { create: [{ batchName: `B-${tag}`, startDate: new Date(), capacity: 10, accessStatus: "OPEN", status: "ACTIVE" }] },
    },
    include: { batches: true },
  });
  const day = (n) => new Date(Date.now() + n * 86400000);
  const event = { venue: "Online", price: 5000, currencyCode: "LKR", totalSlots: 5, status: "PUBLISHED", createdBy: admin.userId };
  const workshop = await prisma.workshop.create({ data: { ...event, title: `Workshop ${tag}`, startsAt: day(7) } });
  const exam = await prisma.mockExam.create({ data: { ...event, title: `Mock ${tag}`, examDate: day(7) } });
  const past = await prisma.mockExam.create({ data: { ...event, title: `Past ${tag}`, examDate: day(-1) } });
  const who = (n) => ({ firstName: n, lastName: tag, email: at(n), phone: "+94770000000", currencyCode: "LKR" });
  const reg = (n, over = {}) => prisma.courseRegistration.create({ data: { ...who(n), courseId: course.courseId, format: "ONLINE", mode: "GROUP", amount: 40000, ...over } });
  const booking = (n, over = {}) => prisma.mockExamBooking.create({ data: { ...who(n), mockExamId: exam.mockExamId, source: "WEBSITE", amount: 5000, ...over } });
  const list = async (query = "", token = adm) => (await call("GET", `/admin/registrations/unpaid?search=${tag}&limit=100${query}`, { token })).body.data;
  const remind = (type, id, token = adm) => call("POST", `/admin/registrations/${type}/${id}/reminder`, { token });

  console.log("\nUnpaid registrations");
  const ann = await reg("ann", { lmsChargeAmount: 4500, lmsChargeUsd: 15, lmsChargeRate: 300 });
  const bob = await booking("bob");
  const cat = await prisma.workshopBooking.create({ data: { ...who("cat"), workshopId: workshop.workshopId, source: "LMS", amount: 5000 } });
  await booking("late", { mockExamId: past.mockExamId });
  await test("everyone unpaid is listed, and people who already have a place are not", async () => {
    await reg("paid", { status: "PAID" });
    await reg("twice"); await reg("TWICE", { status: "PAID", email: at("twice").toUpperCase() });
    const s = await mkStudent("enrolled");
    await prisma.enrollment.create({ data: { studentId: s.studentId, batchId: course.batches[0].batchId, accessStatus: "OPEN", status: "ACTIVE" } });
    await reg("enrolled");
    await booking("held"); await booking("held", { status: "PAID", slotNumber: 1 });
    const data = await list();
    assert.deepStrictEqual(data.items.map((i) => i.email).sort(), ["ann", "bob", "cat", "late"].map(at).sort());
    assert.deepStrictEqual(data.counts, { COURSE: 1, MOCK_EXAM: 2, WORKSHOP: 1 });
    assert.strictEqual(data.items.find((i) => i.email === at("late")).blockedReason, "Already taken place");
    assert.strictEqual(data.items.find((i) => i.email === at("bob")).blockedReason, null);
    const only = await list("&type=WORKSHOP");
    assert.deepStrictEqual([only.items.length, only.pagination.total], [1, 1]);
    const two = await list("&page=2"); assert.strictEqual(two.items.length, 0);
    assert.strictEqual((await call("GET", "/admin/registrations/unpaid?type=NOPE", { token: adm })).status, 400);
    assert.strictEqual((await call("GET", "/admin/registrations/unpaid?search=%25", { token: adm })).body.data.items.length, 0);
  });
  await test("staff see the fee without the LMS charge; only the right staff see the list", async () => {
    const data = await list("", sMgr);
    assert.strictEqual(data.items.find((i) => i.email === at("ann")).amount, 40000);
    assert.ok(!/charge/i.test(JSON.stringify(data)));
    for (const [token, status] of [[eMgr, 403], [undefined, 401], [await tokenFor(at("welcome")).catch(() => undefined), 401]]) {
      assert.strictEqual((await call("GET", "/admin/registrations/unpaid", { token })).status, status);
      assert.strictEqual((await remind("course", ann.registrationId, token ?? null)).status, status);
    }
  });
  await test("the dashboard counts them", async () => {
    const { overview } = (await call("GET", "/admin/dashboard", { token: adm })).body.data;
    assert.ok(overview.unpaidRegistrations >= 4);
  });
  await test("a reminder carries the full amount and the right payment link, and is recorded", async () => {
    await prisma.lmsChargeSetting.deleteMany({});
    await prisma.lmsChargeSetting.create({ data: { isEnabled: true, autoRate: false, usdToLkrRate: 300, eventChargeUsd: 2, courseTiers: [{ maxWeeks: null, chargeUsd: 20 }] } });
    for (const [type, id] of [["course", ann.registrationId], ["mock-exam", bob.bookingId], ["workshop", cat.bookingId]]) {
      const r = await remind(type, id, sMgr);
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.deepStrictEqual([r.body.data.sent, r.body.data.reminderCount], [true, 1]);
      assert.ok(!/charge/i.test(JSON.stringify(r.body)));
    }
    const sent = mail("sendPaymentReminder");
    assert.deepStrictEqual(sent.map((e) => [e.to, e.amount, e.lmsChargeAmount]), [[at("ann"), 46000, 6000], [at("bob"), 5000, 0], [at("cat"), 5000, 0]]);
    assert.ok(sent[0].payUrl.endsWith(`/register/summary?id=${ann.reference}`));
    assert.ok(sent[1].payUrl.endsWith(`/exams/booking?ref=${bob.reference}`));
    assert.ok(sent[2].payUrl.endsWith(`/student/workshops?pay=${cat.reference}`));
  });
  await test("pressing it twice sends one email; ten minutes later it can go again", async () => {
    const r = await booking("double");
    const both = await Promise.all([remind("mock-exam", r.bookingId), remind("mock-exam", r.bookingId)]);
    assert.deepStrictEqual(both.map((b) => b.status).sort(), [200, 409]);
    assert.strictEqual(mail("sendPaymentReminder").length, 1);
    await prisma.mockExamBooking.update({ where: { bookingId: r.bookingId }, data: { lastReminderAt: new Date(Date.now() - 11 * 60000) } });
    assert.strictEqual((await remind("mock-exam", r.bookingId)).body.data.reminderCount, 2);
  });
  await test("a reminder that could not be emailed is not recorded", async () => {
    const r = await reg("mailfail");
    mailWorks = false;
    assert.strictEqual((await remind("course", r.registrationId)).status, 502);
    const row = await prisma.courseRegistration.findUnique({ where: { registrationId: r.registrationId } });
    assert.deepStrictEqual([row.lastReminderAt, row.reminderCount], [null, 0]);
  });
  await test("someone the bank says has paid is confirmed, not reminded", async () => {
    const r = await reg("sneaky", { orderId: `CR-${tag}` });
    const b = await booking("sneaky", { orderId: `MX-${tag}` });
    orders.set(`CR-${tag}`, { amount: 40000 }); orders.set(`MX-${tag}`, { amount: 5000 });
    for (const [type, id] of [["course", r.registrationId], ["mock-exam", b.bookingId]]) {
      assert.deepStrictEqual((await remind(type, id)).body.data, { sent: false, alreadyPaid: true });
    }
    assert.strictEqual(mail("sendPaymentReminder").length, 0);
    assert.strictEqual((await prisma.courseRegistration.findUnique({ where: { registrationId: r.registrationId } })).status, "PAID");
    assert.ok((await prisma.mockExamBooking.findUnique({ where: { bookingId: b.bookingId } })).slotNumber);
  });
  await test("the reminder still goes out when the bank cannot be reached", async () => {
    const r = await reg("bankdown", { orderId: `CRX-${tag}` });
    bankDown = true;
    assert.strictEqual((await remind("course", r.registrationId)).body.data.sent, true);
  });
  await test("no reminder for a past event, a closed course, a paid place or a made-up id", async () => {
    const late = await prisma.mockExamBooking.findFirst({ where: { mockExamId: past.mockExamId } });
    const enrolled = await prisma.courseRegistration.findFirst({ where: { email: at("enrolled") } });
    assert.strictEqual((await remind("mock-exam", late.bookingId)).status, 409);
    assert.strictEqual((await remind("course", enrolled.registrationId)).status, 409);
    for (const [type, id] of [["course", 99999999], ["course", "x"], ["installment", 1], ["constructor", 1]]) assert.strictEqual((await remind(type, id)).status, 404, type);
    await prisma.course.update({ where: { courseId: course.courseId }, data: { status: "INACTIVE" } });
    assert.strictEqual((await remind("course", (await reg("closed")).registrationId)).status, 404);
    assert.strictEqual(mail("sendPaymentReminder").length, 0);
    await prisma.course.update({ where: { courseId: course.courseId }, data: { status: "ACTIVE" } });
  });

  console.log("\nOverdue installments");
  await test("an overdue student can be reminded, unless paid or waiting on a bank slip", async () => {
    const s = await mkStudent("owing");
    const enrollment = await prisma.enrollment.create({ data: { studentId: s.studentId, batchId: course.batches[0].batchId, accessStatus: "OPEN", status: "ACTIVE" } });
    const plan = await prisma.paymentPlan.create({ data: { courseId: course.courseId, planName: "P", totalAmount: 100, numInstallments: 2, status: "ACTIVE" } });
    const inst = (no, over = {}) => prisma.paymentInstallment.create({ data: { enrollmentId: enrollment.enrollmentId, planId: plan.planId, installmentNo: no, amountDue: 50, dueDate: day(-3), status: "UNPAID", ...over } });
    const pay = (method) => prisma.payment.create({ data: { enrollmentId: enrollment.enrollmentId, amount: 50, paymentMethod: method, transactionRef: `${method}-${tag}`, status: "PENDING", paidAt: day(-1) } });
    const [due, paid, slip, abandoned] = [await inst(1), await inst(2, { status: "PAID" }), await inst(3, { paymentId: (await pay("BANK_TRANSFER")).paymentId }), await inst(4, { paymentId: (await pay(require("../src/config/paymentConstants").ONLINE_PAYMENT_METHOD)).paymentId })];
    const go = (i, token = adm) => call("POST", `/payments/installments/${i.installmentId}/reminder`, { token });
    assert.strictEqual((await go(due, sMgr)).status, 403);
    assert.strictEqual((await go(due)).status, 200);
    assert.strictEqual((await go(due)).status, 409);
    assert.strictEqual((await go(paid)).body.data.alreadyPaid, true);
    assert.strictEqual((await go(slip)).status, 409);
    assert.strictEqual((await go(abandoned)).status, 200);
    const sent = mail("sendPaymentReminder");
    assert.strictEqual(sent.length, 2);
    assert.ok(sent[0].payUrl.endsWith("/student/payments"));
    const row = (await call("GET", `/payments/overdue?search=owing`, { token: adm })).body.data.find((i) => i.installmentId === due.installmentId);
    assert.strictEqual(row.reminderCount, 1);
  });

  server.close();
  await prisma.$disconnect();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((error) => { console.error(error); process.exit(1); });

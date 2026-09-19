/**
 * The student portal backend, end to end, against a REAL PostgreSQL database:
 * who may see whose data, what a student may learn from, the dashboard payload,
 * payment / quiz reminders and the account endpoints.
 *
 * SAFETY: it only runs against a database on THIS machine. It seeds its own
 * rows (unique per run) and never touches anything else.
 *
 * Setup (once):
 *   docker run -d --name dash-test -e POSTGRES_PASSWORD=test -e POSTGRES_DB=dash -p 55432:5432 postgres:16-alpine
 *   TEST_DATABASE_URL=postgresql://postgres:test@localhost:55432/dash npx prisma migrate deploy
 * Run:
 *   TEST_DATABASE_URL=postgresql://postgres:test@localhost:55432/dash npm run test:dashboard:db
 */
const assert = require("assert");
const http = require("http");

const TEST_URL = process.env.TEST_DATABASE_URL;
if (!TEST_URL) {
  console.log("Skipped: set TEST_DATABASE_URL to a LOCAL Postgres (see the header of this file).");
  process.exit(0);
}
let host = "";
try {
  host = new URL(TEST_URL).hostname;
} catch {
  /* handled below */
}
if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(host)) {
  console.error(`Refusing to run: TEST_DATABASE_URL host "${host}" is not local. This suite only runs against a database on this machine.`);
  process.exit(1);
}

// Everything below must see the test database, never the one in .env
process.env.DATABASE_URL = TEST_URL;
process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || "test-access-secret";
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || "test-refresh-secret";

require("nodemailer").createTestAccount = async () => {
  throw new Error("offline in tests");
};

const app = require("../src/app");
const prisma = require("../src/config/db");
const { createToken } = require("../src/middleware/auth.middleware");
const reminders = require("../src/services/studentNotification.service");
const { buildDashboard } = require("../src/services/studentDashboard.service");

/* ------------------------------------------------------------------ */
/* HTTP helpers                                                         */
/* ------------------------------------------------------------------ */

let server;
let base;

const tokenFor = (payload) => createToken(payload, process.env.JWT_ACCESS_SECRET);

function request(method, urlPath, { token, body } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const req = http.request(
      base + urlPath,
      {
        method,
        headers: {
          ...(data ? { "Content-Type": "application/json", "Content-Length": data.length } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let json = null;
          try { json = JSON.parse(text); } catch { /* not json */ }
          resolve({ status: res.statusCode, json, text });
        });
      }
    );
    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
}

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ✅ ${name}`);
  } catch (err) {
    failed += 1;
    console.log(`  ❌ ${name}\n     ${(err.stack || err.message).split("\n").slice(0, 5).join("\n     ")}`);
  }
}
const expectStatus = (res, code, label = "") =>
  assert.strictEqual(res.status, code, `${label} expected ${code}, got ${res.status}: ${res.text.slice(0, 300)}`);

/* ------------------------------------------------------------------ */
/* Seed                                                                 */
/* ------------------------------------------------------------------ */

const RUN = Date.now().toString(36);
const HOUR = 3600 * 1000;
const seed = {};

async function seedData() {
  const mkUser = (name, role) =>
    prisma.user.create({
      data: { fullName: name, email: `${name.toLowerCase().replace(/\s+/g, "-")}-${RUN}@dash.test`, passwordHash: "x", role, status: "ACTIVE" },
    });

  seed.admin = await mkUser("Dash Admin", "ADMIN");
  const uA = await mkUser("Asiri Jayakodi", "STUDENT");
  const uB = await mkUser("Bimal Perera", "STUDENT");
  const uC = await mkUser("Chamari Silva", "STUDENT");
  seed.userA = uA; seed.userB = uB; seed.userC = uC;
  seed.sA = await prisma.student.create({ data: { userId: uA.userId, studentCode: `DA-${RUN}` } });
  seed.sB = await prisma.student.create({ data: { userId: uB.userId, studentCode: `DB-${RUN}` } });
  seed.sC = await prisma.student.create({ data: { userId: uC.userId, studentCode: `DC-${RUN}` } });

  const mkCourse = (name, price) => prisma.course.create({ data: { courseName: `${name} ${RUN}`, price, durationWeeks: 12, status: "ACTIVE" } });
  seed.c1 = await mkCourse("Course One", "30000.00");
  seed.c2 = await mkCourse("Course Two", "20000.00");
  seed.c3 = await mkCourse("Course Three", "10000.00");

  const mkModule = (courseId, name, order) => prisma.module.create({ data: { courseId, moduleName: name, moduleOrder: order, status: "ACTIVE" } });
  seed.m1 = await mkModule(seed.c1.courseId, "Module A", 1);
  seed.m2 = await mkModule(seed.c1.courseId, "Module B", 2);
  seed.m3 = await mkModule(seed.c2.courseId, "Module C", 1);
  seed.m4 = await mkModule(seed.c3.courseId, "Module D", 1);

  const mkBatch = (courseId, name) => prisma.batch.create({ data: { courseId, batchName: `${name} ${RUN}`, capacity: 50, accessStatus: "OPEN", status: "ACTIVE" } });
  seed.b1 = await mkBatch(seed.c1.courseId, "Batch One");
  seed.b2 = await mkBatch(seed.c2.courseId, "Batch Two");
  seed.b3 = await mkBatch(seed.c3.courseId, "Batch Three");

  const mkEnrollment = (studentId, batchId, accessStatus = "OPEN") =>
    prisma.enrollment.create({ data: { studentId, batchId, accessStatus, status: "ACTIVE" } });
  seed.eA1 = await mkEnrollment(seed.sA.studentId, seed.b1.batchId);          // A: course 1, open
  seed.eA2 = await mkEnrollment(seed.sA.studentId, seed.b2.batchId, "CLOSED"); // A: course 2, access blocked
  seed.eB3 = await mkEnrollment(seed.sB.studentId, seed.b3.batchId);          // B: course 3

  const mkMaterial = (batchId, moduleId, title, type = "VIDEO", extra = {}) =>
    prisma.lectureMaterial.create({
      data: { batchId, moduleId, title, materialType: type, uploadedBy: seed.admin.userId, status: "ACTIVE", visibility: "VISIBLE", durationSecs: 600, ...extra },
    });
  // uploaded in a scrambled order on purpose: curriculum order must win over upload order
  seed.v3 = await mkMaterial(seed.b1.batchId, seed.m2.moduleId, "Lesson 3 (module B)");
  seed.v1 = await mkMaterial(seed.b1.batchId, seed.m1.moduleId, "Lesson 1 (module A)");
  seed.v2 = await mkMaterial(seed.b1.batchId, seed.m1.moduleId, "Lesson 2 (module A)");
  seed.pdf = await mkMaterial(seed.b1.batchId, seed.m1.moduleId, "Handout", "PDF");
  seed.v4 = await mkMaterial(seed.b2.batchId, seed.m3.moduleId, "Closed course lesson");
  seed.v5 = await mkMaterial(seed.b3.batchId, seed.m4.moduleId, "Other student's lesson");

  // A finished lesson 1 and is part-way through lesson 2
  await prisma.materialProgress.create({ data: { studentId: seed.sA.studentId, materialId: seed.v1.materialId, watchedSecs: 600, isCompleted: true } });
  await prisma.materialProgress.create({ data: { studentId: seed.sA.studentId, materialId: seed.v2.materialId, watchedSecs: 240, isCompleted: false } });

  const now = Date.now();
  const mkExam = (batchId, moduleId, title, startAt, endAt, extra = {}) =>
    prisma.exam.create({
      data: {
        batchId, moduleId, title, examType: "QUIZ", category: "modular", totalMarks: 10, passMarks: 5, durationMins: 20,
        startAt: new Date(startAt), endAt: new Date(endAt), createdBy: seed.admin.userId, status: "PUBLISHED", ...extra,
      },
    });
  seed.qOpen = await mkExam(seed.b1.batchId, seed.m1.moduleId, "Open quiz", now - HOUR, now + 2 * HOUR);
  seed.qFresh = await mkExam(seed.b1.batchId, seed.m1.moduleId, "Fresh open quiz", now - HOUR, now + 2 * HOUR);
  seed.qSoon = await mkExam(seed.b1.batchId, seed.m1.moduleId, "Soon quiz", now + 3 * HOUR, now + 5 * HOUR);
  seed.qLater = await mkExam(seed.b1.batchId, seed.m1.moduleId, "Much later quiz", now + 5 * 24 * HOUR, now + 6 * 24 * HOUR);
  seed.qPast = await mkExam(seed.b1.batchId, seed.m1.moduleId, "Past quiz", now - 48 * HOUR, now - 24 * HOUR);
  seed.qFinal = await mkExam(seed.b1.batchId, null, "Final exam", now - HOUR, now + 2 * HOUR, { examType: "FINAL", category: "final" });
  seed.qClosedCourse = await mkExam(seed.b2.batchId, seed.m3.moduleId, "Quiz of the blocked course", now - HOUR, now + 2 * HOUR);
  seed.qOther = await mkExam(seed.b3.batchId, seed.m4.moduleId, "Someone else's quiz", now - HOUR, now + 2 * HOUR);

  await prisma.examAttempt.create({
    data: { examId: seed.qPast.examId, studentId: seed.sA.studentId, status: "SUBMITTED", score: 8, submittedAt: new Date(now - 30 * HOUR) },
  });
  const mock = await prisma.studentMockExam.create({
    data: { studentId: seed.sA.studentId, courseId: seed.c1.courseId, moduleId: seed.m1.moduleId, examSource: "lesson", totalQuestions: 10, durationMins: 20 },
  });
  seed.mockAttempt = await prisma.studentMockExamAttempt.create({
    data: { mockExamId: mock.id, attemptNumber: 1, status: "submitted", score: 7, totalMarks: 10, percentage: 70, isAboveCutoff: true, submittedAt: new Date(now - 2 * HOUR) },
  });

  // Payments: A has a plan on course 1 with a spread of due dates
  seed.plan = await prisma.paymentPlan.create({
    data: { courseId: seed.c1.courseId, planName: "Five installments", totalAmount: "30000.00", numInstallments: 5, status: "ACTIVE" },
  });

  seed.tokens = {
    admin: tokenFor({ userId: seed.admin.userId, email: seed.admin.email, role: "ADMIN" }),
    a: tokenFor({ userId: uA.userId, email: uA.email, role: "STUDENT", studentId: seed.sA.studentId }),
    b: tokenFor({ userId: uB.userId, email: uB.email, role: "STUDENT", studentId: seed.sB.studentId }),
    c: tokenFor({ userId: uC.userId, email: uC.email, role: "STUDENT", studentId: seed.sC.studentId }),
    // an older token that only carries the user id
    aLegacy: tokenFor({ userId: uA.userId, email: uA.email, role: "STUDENT" }),
  };
}

const A = () => seed.sA.studentId;
const B = () => seed.sB.studentId;
const C = () => seed.sC.studentId;

/* ------------------------------------------------------------------ */

async function main() {
  server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
  const origWarn = console.warn;
  const origError = console.error;
  console.warn = () => {};
  console.error = () => {};

  try {
    await seedData();
    const { admin, a, b, c, aLegacy } = seed.tokens;

    console.log("\n=== Who may see whose data ===");

    await test("student routes need a token", async () => {
      for (const p of [
        `/api/students/${A()}/quizzes`,
        `/api/students/${A()}/practice-questions?course_id=${seed.c1.courseId}`,
        `/api/students/${A()}/analytics/module-strength?course_id=${seed.c1.courseId}`,
        `/api/students/${A()}/final-mock-status?course_id=${seed.c1.courseId}`,
        `/api/student-portal/recordings`,
        `/api/student-portal/recordings/${seed.v1.materialId}`,
        `/api/students/notifications`,
        `/api/account/system`,
      ]) {
        expectStatus(await request("GET", p), 401, p);
      }
    });

    await test("a student cannot use another student's id (quizzes, analytics, practice, mock, recordings)", async () => {
      for (const p of [
        `/api/students/${A()}/quizzes`,
        `/api/students/${A()}/practice-questions?course_id=${seed.c1.courseId}`,
        `/api/students/${A()}/analytics/module-strength?course_id=${seed.c1.courseId}`,
        `/api/students/${A()}/analytics/final-mock-trend?course_id=${seed.c1.courseId}`,
        `/api/students/${A()}/final-mock-status?course_id=${seed.c1.courseId}`,
        `/api/student-portal/recordings?student_id=${A()}`,
      ]) {
        expectStatus(await request("GET", p, { token: b }), 403, p);
      }
      expectStatus(await request("POST", `/api/students/${A()}/quizzes/${seed.qOpen.examId}/start`, { token: b }), 403, "start as A");
      expectStatus(await request("POST", `/api/students/${A()}/mock-exams`, { token: b, body: {} }), 403, "mock exam as A");
      expectStatus(
        await request("POST", `/api/practice-questions/1/check`, { token: b, body: { student_id: A(), selected_option_id: 1 } }),
        403,
        "practice check as A"
      );
    });

    await test("a student can use their own id, an admin can use any", async () => {
      expectStatus(await request("GET", `/api/students/${A()}/quizzes`, { token: a }), 200, "own");
      expectStatus(await request("GET", `/api/students/${A()}/quizzes`, { token: aLegacy }), 200, "legacy token without studentId");
      expectStatus(await request("GET", `/api/students/${A()}/quizzes`, { token: admin }), 200, "admin");
    });

    await test("the admin-only mock-exam settings are no longer open to the public or to students", async () => {
      for (const [m, p, body] of [
        ["PUT", `/api/admin/students/${A()}/final-mock-access/reset`, { course_id: seed.c1.courseId }],
        ["POST", `/api/admin/courses/${seed.c1.courseId}/final-exam-cutoff`, { cutoff_marks: 60 }],
        ["GET", `/api/admin/courses/${seed.c1.courseId}/final-exam-cutoff`],
        ["GET", `/api/admin/courses/${seed.c1.courseId}/analytics/cohort-module-strength`],
      ]) {
        expectStatus(await request(m, p, { body }), 401, `anon ${m} ${p}`);
        expectStatus(await request(m, p, { token: a, body }), 403, `student ${m} ${p}`);
      }
      const ok = await request("GET", `/api/admin/courses/${seed.c1.courseId}/final-exam-cutoff`, { token: admin });
      assert.ok(ok.status < 400, `admin should still be able to read the cutoff, got ${ok.status}`);
    });

    await test("another student's mock-exam attempt is reported missing", async () => {
      const res = await request("GET", `/api/mock-exams/attempts/${seed.mockAttempt.id}`, { token: b });
      expectStatus(res, 404);
      expectStatus(await request("GET", `/api/mock-exams/attempts/${seed.mockAttempt.id}`, { token: a }), 200, "owner");
      expectStatus(await request("POST", `/api/mock-exams/attempts/${seed.mockAttempt.id}/submit`, { token: b, body: { answers: [] } }), 404, "submit as B");
    });

    console.log("\n=== Courses a student may study ===");

    await test("'my courses' lists only enrolled courses with open access, not the whole catalogue", async () => {
      const names = async (token, sid) => (await request("GET", `/api/students/${sid}/courses`, { token })).json.data.map((x) => x.course_name);
      assert.deepStrictEqual(await names(a, A()), [`Course One ${RUN}`]);        // course two is blocked, three is not hers
      assert.deepStrictEqual(await names(b, B()), [`Course Three ${RUN}`]);
      assert.deepStrictEqual(await names(c, C()), []);
      expectStatus(await request("GET", `/api/students/${A()}/courses`, { token: b }), 403, "someone else's list");
      expectStatus(await request("GET", `/api/students/${A()}/courses`), 401, "anonymous");
    });

    await test("practice questions and mock exams are only for courses the student can study", async () => {
      const practice = (token, sid, course) => request("GET", `/api/students/${sid}/practice-questions?course_id=${course.courseId}`, { token });
      expectStatus(await practice(a, A(), seed.c1), 200, "own course");
      expectStatus(await practice(a, A(), seed.c2), 403, "blocked course");
      expectStatus(await practice(a, A(), seed.c3), 403, "someone else's course");
      const mock = (course) => request("POST", `/api/students/${A()}/mock-exams`, { token: a, body: { course_id: course.courseId, exam_source: "mixed_mock", total_questions: 5, duration_mins: 10 } });
      expectStatus(await mock(seed.c2), 403, "mock, blocked course");
      expectStatus(await mock(seed.c3), 403, "mock, someone else's course");
      assert.strictEqual(await prisma.studentMockExam.count({ where: { studentId: A(), courseId: { in: [seed.c2.courseId, seed.c3.courseId] } } }), 0);
    });

    console.log("\n=== Learning access (recordings) ===");

    await test("a student sees only the recordings of courses they are enrolled in", async () => {
      const res = await request("GET", "/api/student-portal/recordings", { token: a });
      expectStatus(res, 200);
      const titles = res.json.data.recordings.map((r) => r.title).sort();
      assert.deepStrictEqual(titles, ["Closed course lesson", "Lesson 1 (module A)", "Lesson 2 (module A)", "Lesson 3 (module B)"]);
      assert.strictEqual(res.json.data.student_name, "Asiri Jayakodi");
      assert.strictEqual(res.json.data.student_code, `DA-${RUN}`);

      const other = await request("GET", "/api/student-portal/recordings", { token: b });
      assert.deepStrictEqual(other.json.data.recordings.map((r) => r.title), ["Other student's lesson"]);
    });

    await test("a student with no enrolment sees nothing (no demo data, no stranger's name)", async () => {
      const res = await request("GET", "/api/student-portal/recordings", { token: c });
      expectStatus(res, 200);
      assert.deepStrictEqual(res.json.data.recordings, []);
      assert.strictEqual(res.json.data.student_name, "Chamari Silva");
    });

    await test("a course with blocked access is listed but locked, and never exposes its file", async () => {
      const res = await request("GET", "/api/student-portal/recordings", { token: a });
      const closed = res.json.data.recordings.find((r) => r.title === "Closed course lesson");
      assert.strictEqual(closed.is_locked, true);
      assert.strictEqual(closed.lock_reason, "ACCESS_CLOSED");
      assert.strictEqual(closed.file_url, null);
      const open = res.json.data.recordings.filter((r) => r.title.startsWith("Lesson"));
      assert.ok(open.every((r) => r.is_locked === false), "open course lessons must not be locked (the old code locked everything after the 5th)");
    });

    await test("watching progress and durations are real", async () => {
      const res = await request("GET", "/api/student-portal/recordings", { token: a });
      const l1 = res.json.data.recordings.find((r) => r.title === "Lesson 1 (module A)");
      const l2 = res.json.data.recordings.find((r) => r.title === "Lesson 2 (module A)");
      assert.strictEqual(l1.watched_pct, 100);
      assert.strictEqual(l2.watched_pct, 40);
      assert.strictEqual(l2.duration_label, "10:00");
    });

    await test("player: own open course OK; other course 404; blocked course 403; sibling list stays in the batch", async () => {
      const ok = await request("GET", `/api/student-portal/recordings/${seed.v1.materialId}`, { token: a });
      expectStatus(ok, 200);
      assert.deepStrictEqual(
        ok.json.data.module_sidebar.recordings.map((r) => r.title).sort(),
        ["Lesson 1 (module A)", "Lesson 2 (module A)"]
      );
      assert.strictEqual(ok.json.data.watermark.student_name, "Asiri Jayakodi");
      expectStatus(await request("GET", `/api/student-portal/recordings/${seed.v5.materialId}`, { token: a }), 404, "not enrolled");
      expectStatus(await request("GET", `/api/student-portal/recordings/${seed.v4.materialId}`, { token: a }), 403, "access blocked");
    });

    await test("saving progress: only for open enrolled courses, and finishing a lesson is permanent", async () => {
      const post = (token, id, body) => request("POST", `/api/student-portal/recordings/${id}/progress`, { token, body });
      expectStatus(await post(a, seed.v5.materialId, { watched_secs: 10 }), 404, "not enrolled");
      expectStatus(await post(a, seed.v4.materialId, { watched_secs: 10 }), 404, "blocked");
      expectStatus(await post(b, seed.v1.materialId, { watched_secs: 10 }), 404, "other student");
      // student_id in the body cannot be used to write as someone else
      expectStatus(await post(b, seed.v5.materialId, { student_id: A(), watched_secs: 10 }), 403, "spoofed student_id");

      expectStatus(await post(a, seed.v3.materialId, { watched_secs: 599, is_completed: true }), 200, "finish");
      // watching it again from the start must not un-complete it
      const again = await post(a, seed.v3.materialId, { watched_secs: 5, is_completed: false });
      expectStatus(again, 200);
      assert.strictEqual(again.json.data.isCompleted, true);
      assert.strictEqual(again.json.data.watchedSecs, 5);
      assert.strictEqual(
        (await prisma.materialProgress.count({ where: { studentId: B() } })),
        0,
        "nothing may have been written for the other student"
      );
    });

    console.log("\n=== Quizzes ===");

    await test("the quiz list only holds quizzes of the student's own open courses", async () => {
      const res = await request("GET", `/api/students/${A()}/quizzes`, { token: a });
      const titles = res.json.data.quizzes.map((q) => q.title);
      assert.ok(titles.includes("Open quiz") && titles.includes("Soon quiz"));
      assert.ok(!titles.includes("Someone else's quiz"), "another course's quiz");
      assert.ok(!titles.includes("Quiz of the blocked course"), "a course whose access is blocked");
      const none = await request("GET", `/api/students/${C()}/quizzes`, { token: c });
      assert.deepStrictEqual(none.json.data.quizzes, [], "a student with no enrolment must not be shown every quiz");
    });

    await test("starting a quiz: open one works; not-yet-open, closed, other course, blocked course and ineligible final are refused", async () => {
      const start = (studentToken, sid, quiz) => request("POST", `/api/students/${sid}/quizzes/${quiz.examId}/start`, { token: studentToken });
      expectStatus(await start(a, A(), seed.qSoon), 400, "not started");
      assert.match((await start(a, A(), seed.qSoon)).json.message, /not started/);
      expectStatus(await start(a, A(), seed.qPast), 400, "closed");
      expectStatus(await start(a, A(), seed.qOther), 403, "other course");
      expectStatus(await start(a, A(), seed.qClosedCourse), 403, "blocked course");
      expectStatus(await start(a, A(), seed.qFinal), 403, "final not earned");
      expectStatus(await start(a, A(), seed.qOpen), 200, "open quiz");
      // and again: resuming an attempt in progress is fine
      expectStatus(await start(a, A(), seed.qOpen), 200, "resume");
    });

    await test("a final exam opens once the student has earned it", async () => {
      await prisma.finalMockAccess.create({ data: { studentId: A(), courseId: seed.c1.courseId, attemptsUsed: 1, maxAttempts: 3, isEligible: true } });
      expectStatus(await request("POST", `/api/students/${A()}/quizzes/${seed.qFinal.examId}/start`, { token: a }), 200);
    });

    console.log("\n=== Dashboard ===");

    let dash;
    await test("GET /students/dashboard: the new lean shape (no assignments, attendance or payments)", async () => {
      const res = await request("GET", "/api/students/dashboard", { token: a });
      expectStatus(res, 200);
      dash = res.json.data;
      assert.deepStrictEqual(
        Object.keys(dash).sort(),
        ["continueLearning", "courses", "recentResults", "studentProfile", "summaryMetrics", "upcomingExams"]
      );
      assert.strictEqual(dash.studentProfile.fullName, "Asiri Jayakodi");
      assert.strictEqual(dash.studentProfile.studentCode, `DA-${RUN}`);
    });

    await test("progress counts recordings only (a PDF cannot hold it below 100%) and follows the curriculum order", async () => {
      const course = dash.courses.find((x) => x.courseName.startsWith("Course One"));
      assert.strictEqual(course.totalMaterials, 3, "3 videos, the PDF is not counted");
      // v1 was completed in the seed and v3 was completed by the progress test above
      assert.strictEqual(course.completedMaterials, 2);
      assert.strictEqual(course.progressPct, 67);
      assert.strictEqual(course.nextMaterial.title, "Lesson 2 (module A)", "the only unfinished lesson");
      assert.strictEqual(dash.summaryMetrics.enrolledCoursesCount, 2);
      assert.strictEqual(dash.summaryMetrics.totalLessons, 4);
    });

    await test("a course with blocked access is flagged, and 'continue learning' never points into it", async () => {
      const blocked = dash.courses.find((x) => x.courseName.startsWith("Course Two"));
      assert.strictEqual(blocked.accessStatus, "CLOSED");
      assert.strictEqual(dash.continueLearning.courseName.startsWith("Course One"), true);
    });

    await test("continue learning resumes the lesson the student is part-way through", async () => {
      assert.strictEqual(dash.continueLearning.materialId, seed.v2.materialId);
      assert.strictEqual(dash.continueLearning.watchedSecs, 240);
      assert.strictEqual(dash.continueLearning.hasStarted, true);
    });

    await test("upcoming: open and soon quizzes of open courses, in date order; done/closed/foreign ones are left out", async () => {
      const titles = dash.upcomingExams.map((e) => e.title);
      assert.ok(titles.includes("Open quiz") && titles.includes("Soon quiz") && titles.includes("Final exam"));
      assert.ok(!titles.includes("Past quiz"), "already over");
      assert.ok(!titles.includes("Someone else's quiz"));
      assert.ok(!titles.includes("Quiz of the blocked course"));
      const open = dash.upcomingExams.find((e) => e.title === "Open quiz");
      const soon = dash.upcomingExams.find((e) => e.title === "Soon quiz");
      assert.strictEqual(open.state, "OPEN");
      assert.strictEqual(soon.state, "SCHEDULED");
      assert.strictEqual(open.examType, "QUIZ");
    });

    await test("recent results: quiz attempts and mock exams together, newest first, with percentages", async () => {
      const kinds = dash.recentResults.map((r) => r.type);
      assert.deepStrictEqual(kinds, ["MOCK", "QUIZ"]); // mock 2h ago, quiz 30h ago
      assert.strictEqual(dash.recentResults[0].percentage, 70);
      assert.strictEqual(dash.recentResults[0].isPassed, true);
      assert.strictEqual(dash.recentResults[1].percentage, 80);
      assert.strictEqual(dash.recentResults[1].isPassed, true);
    });

    await test("a student with nothing yet still gets a valid, empty dashboard", async () => {
      const res = await request("GET", "/api/students/dashboard", { token: c });
      expectStatus(res, 200);
      assert.deepStrictEqual(res.json.data.courses, []);
      assert.strictEqual(res.json.data.continueLearning, null);
      assert.strictEqual(res.json.data.summaryMetrics.overallProgressPct, 0);
    });

    await test("the dashboard answers with the student's OWN data even if the token is old (no studentId)", async () => {
      const res = await request("GET", "/api/students/dashboard", { token: aLegacy });
      expectStatus(res, 200);
      assert.strictEqual(res.json.data.studentProfile.studentId, A());
    });

    await test("buildDashboard: a lesson finished long ago is not offered as 'continue', a fresh course starts at its first lesson", () => {
      const raw = {
        student: { studentId: 1, studentCode: "X", user: { fullName: "T" } },
        enrollments: [{ enrollmentId: 1, batchId: 9, accessStatus: "OPEN", status: "ACTIVE", batch: { batchId: 9, batchName: "B", course: { courseId: 4, courseName: "C" } } }],
        materials: [
          { materialId: 1, batchId: 9, title: "L1", durationSecs: 60, module: { moduleName: "M" }, materialProgress: [{ isCompleted: true, watchedSecs: 60, updatedAt: new Date() }] },
          { materialId: 2, batchId: 9, title: "L2", durationSecs: 60, module: { moduleName: "M" }, materialProgress: [] },
        ],
      };
      const out = buildDashboard(raw);
      assert.strictEqual(out.continueLearning.materialId, 2);
      assert.strictEqual(out.continueLearning.hasStarted, false);
    });

    console.log("\n=== Reminders: what should be reminded ===");

    // 10 Oct 2026, 11:30 in Colombo (06:00 UTC): "today" is the 10th
    const NOW = new Date("2026-10-10T06:00:00Z");
    const day = (n) => new Date(Date.UTC(2026, 9, 10 + n));
    const inst = (id, no, dueDate, extra = {}) => ({ installmentId: id, installmentNo: no, dueDate, amountDue: 6000, status: "UNPAID", payment: null, courseName: "MRCGP AKT", ...extra });
    const SETTINGS = { general: { dateFormat: "DD/MM/YYYY", timezone: "Asia/Colombo (GMT+05:30)" }, payment: { currencySymbol: "Rs.", installmentReminderDays: 3, enableOverdueAlerts: true } };
    const build = (overrides) => reminders.buildReminders({ installments: [], exams: [], finalEligibleCourseIds: new Set(), settings: SETTINGS, preferences: {}, now: NOW, ...overrides });

    await test("payments: overdue, due today, within 3 days, within a week, and later (no reminder)", async () => {
      const out = build({
        installments: [inst(1, 1, day(-2)), inst(2, 2, day(0)), inst(3, 3, day(2)), inst(4, 4, day(3)), inst(5, 5, day(5)), inst(6, 6, day(7)), inst(7, 7, day(8)), inst(8, 8, day(30))],
      });
      const kindOf = (id) => out.find((r) => r.targetId === id)?.kind;
      assert.strictEqual(kindOf(1), "PAYMENT_OVERDUE");
      assert.strictEqual(kindOf(2), "PAYMENT_URGENT");
      assert.strictEqual(out.find((r) => r.targetId === 2).title, "Payment due today");
      assert.strictEqual(kindOf(3), "PAYMENT_URGENT");
      assert.strictEqual(kindOf(4), "PAYMENT_URGENT");   // exactly 3 days
      assert.strictEqual(kindOf(5), "PAYMENT_DUE_SOON");
      assert.strictEqual(kindOf(6), "PAYMENT_DUE_SOON"); // exactly 7 days
      assert.strictEqual(kindOf(7), undefined);
      assert.strictEqual(kindOf(8), undefined);
    });

    await test("payment text follows the administrator's currency and date format", async () => {
      const out = build({
        installments: [inst(1, 2, day(5))],
        settings: { ...SETTINGS, general: { ...SETTINGS.general, dateFormat: "D MMMM YYYY" }, payment: { ...SETTINGS.payment, currencySymbol: "LKR" } },
      });
      assert.strictEqual(out[0].message, "Installment 2 of MRCGP AKT (LKR 6,000) is due on 15 October 2026.");
    });

    await test("'today' is the administrator's day: at 02:00 Colombo on the 10th (20:30 UTC on the 9th) a due date of the 10th is still today", async () => {
      const early = new Date("2026-10-09T20:30:00Z");
      const out = build({ installments: [inst(1, 1, day(0))], now: early });
      assert.strictEqual(out[0].title, "Payment due today");
    });

    await test("a payment or slip already on its way is not nagged about; an abandoned online attempt is", async () => {
      const out = build({
        installments: [
          inst(1, 1, day(1), { payment: { status: "PENDING", paymentMethod: "Bank Transfer", paidAt: new Date(NOW.getTime() - 3 * 86400000) } }),
          inst(2, 2, day(1), { payment: { status: "PENDING", paymentMethod: "Online", paidAt: new Date(NOW.getTime() - 5 * 60000) } }),
          inst(3, 3, day(1), { payment: { status: "PENDING", paymentMethod: "Online", paidAt: new Date(NOW.getTime() - 60 * 60000) } }),
        ],
      });
      assert.deepStrictEqual(out.map((r) => r.targetId), [3]);
    });

    await test("settings and preferences switch reminders off", async () => {
      const list = [inst(1, 1, day(-1)), inst(2, 2, day(1))];
      assert.strictEqual(build({ installments: list, settings: { ...SETTINGS, payment: { ...SETTINGS.payment, enableOverdueAlerts: false } } }).length, 1);
      assert.strictEqual(build({ installments: list, preferences: { notifications: { payments: { installmentReminder: false, paymentOverdue: false } } } }).length, 0);
      // each payment switch controls its own reminders
      assert.deepStrictEqual(build({ installments: list, preferences: { notifications: { payments: { installmentReminder: false } } } }).map((r) => r.kind), ["PAYMENT_OVERDUE"]);
      assert.deepStrictEqual(build({ installments: list, preferences: { notifications: { payments: { paymentOverdue: false } } } }).map((r) => r.kind), ["PAYMENT_URGENT"]);
      // and the in-app channel switch turns everything off
      assert.strictEqual(build({ installments: list, preferences: { notifications: { channels: { inApp: false } } } }).length, 0);
      const exam = { examId: 1, title: "Q", examType: "QUIZ", startAt: new Date(NOW.getTime() + HOUR), endAt: new Date(NOW.getTime() + 3 * HOUR), durationMins: 30, courseName: "C", attemptCount: 0 };
      assert.strictEqual(build({ exams: [exam] }).length, 1);
      assert.strictEqual(build({ exams: [exam], preferences: { notifications: { exams: { upcomingExam: false, examReminder: false } } } }).length, 0);
    });

    await test("quizzes: heads-up within 24h, 'open now' while running unless already attempted, nothing for a final not earned", async () => {
      const mk = (id, startH, endH, extra = {}) => ({ examId: id, title: `Q${id}`, examType: "QUIZ", category: "modular", startAt: new Date(NOW.getTime() + startH * HOUR), endAt: new Date(NOW.getTime() + endH * HOUR), durationMins: 30, courseName: "C", courseId: 1, attemptCount: 0, ...extra });
      const out = build({
        exams: [mk(1, 3, 5), mk(2, 30, 40), mk(3, -1, 2), mk(4, -1, 2, { attemptCount: 1 }), mk(5, -1, 2, { examType: "FINAL", category: "final" })],
      });
      const kindOf = (id) => out.find((r) => r.targetId === id)?.kind;
      assert.strictEqual(kindOf(1), "QUIZ_STARTING_SOON");
      assert.strictEqual(kindOf(2), undefined, "more than a day away");
      assert.strictEqual(kindOf(3), "QUIZ_OPEN");
      assert.strictEqual(kindOf(4), undefined, "already started it");
      assert.strictEqual(kindOf(5), undefined, "final exam not earned");
      const eligible = build({ exams: [mk(5, -1, 2, { examType: "FINAL", category: "final" })], finalEligibleCourseIds: new Set([1]) });
      assert.strictEqual(eligible[0].title, "Exam is open now");
    });

    await test("times in quiz reminders are in the administrator's timezone", async () => {
      const exam = { examId: 1, title: "Q", examType: "QUIZ", startAt: new Date("2026-10-10T09:00:00Z"), endAt: new Date("2026-10-10T11:00:00Z"), durationMins: 30, courseName: "", attemptCount: 0 };
      const out = build({ exams: [exam] });
      assert.match(out[0].message, /opens on 10\/10\/2026 at 2:30 PM/);
    });

    await test("timezone offsets: explicit GMT, IANA name, unknown", async () => {
      assert.strictEqual(reminders.timezoneOffsetMinutes("Asia/Colombo (GMT+05:30)"), 330);
      assert.strictEqual(reminders.timezoneOffsetMinutes("America/New_York (GMT-05:00)"), -300);
      assert.strictEqual(reminders.timezoneOffsetMinutes("Asia/Kolkata"), 330);
      assert.strictEqual(reminders.timezoneOffsetMinutes(""), 0);
    });

    console.log("\n=== Reminders: stored, deduplicated and retired ===");

    // The quizzes were seeded around the real clock, so this part runs on it too:
    // "today" is today in the administrator's timezone (Colombo, +05:30)
    const localToday = new Date(Date.now() + 330 * 60000);
    const TODAY = Date.UTC(localToday.getUTCFullYear(), localToday.getUTCMonth(), localToday.getUTCDate());
    const realDay = (n) => new Date(TODAY + n * 86400000);

    // Give student A installments on course 1
    const mkInst = (no, dueDate, extra = {}) =>
      prisma.paymentInstallment.create({
        data: { enrollmentId: seed.eA1.enrollmentId, planId: seed.plan.planId, installmentNo: no, amountDue: "6000.00", dueDate, status: "UNPAID", ...extra },
      });
    seed.i = {
      overdue: await mkInst(1, realDay(-2)),
      today: await mkInst(2, realDay(0)),
      soon: await mkInst(3, realDay(5)),
      later: await mkInst(4, realDay(40)),
    };
    const unreadFor = (userId) => prisma.notificationRecipient.count({ where: { userId, isRead: false } });
    const sync = (extra = {}) => reminders.syncStudentReminders(seed.userA.userId, A(), { now: new Date(), force: true, ...extra });
    const about = (keys, group, id) => keys.some((k) => new RegExp(`^${group}[A-Z_]*:${id}(:read)?$`).test(k));
    const titlesFor = async (userId) =>
      (await prisma.notificationRecipient.findMany({ where: { userId }, include: { notification: true } })).map((r) => `${r.notification.targetType}:${r.notification.targetId}${r.isRead ? ":read" : ""}`).sort();

    await test("first sync creates one reminder per installment / quiz at its current stage", async () => {
      const res = await sync();
      assert.ok(res.created >= 5, `created ${res.created}`);
      const all = await titlesFor(seed.userA.userId);
      assert.ok(all.includes(`PAYMENT_OVERDUE:${seed.i.overdue.installmentId}`));
      assert.ok(all.includes(`PAYMENT_URGENT:${seed.i.today.installmentId}`));
      assert.ok(all.includes(`PAYMENT_DUE_SOON:${seed.i.soon.installmentId}`));
      assert.ok(!about(all, "PAYMENT_", seed.i.later.installmentId), "an installment weeks away gets no reminder");
      assert.ok(all.includes(`QUIZ_STARTING_SOON:${seed.qSoon.examId}`));
      assert.ok(all.includes(`QUIZ_OPEN:${seed.qFresh.examId}`), "an open quiz she has not started");
      assert.ok(!about(all, "QUIZ_", seed.qOpen.examId), "a quiz she already started needs no reminder");
      assert.ok(!about(all, "QUIZ_", seed.qLater.examId), "a quiz days away gets no reminder");
      assert.ok(!about(all, "QUIZ_", seed.qOther.examId) && !about(all, "QUIZ_", seed.qClosedCourse.examId));
    });

    await test("the author is an administrator and the notification is addressed only to this student", async () => {
      const rows = await prisma.notification.findMany({ where: { targetType: { startsWith: "PAYMENT_" }, recipients: { some: { userId: seed.userA.userId } } }, include: { recipients: true } });
      assert.ok(rows.length >= 3);
      for (const n of rows) {
        const author = await prisma.user.findUnique({ where: { userId: n.createdBy } });
        assert.strictEqual(author.role, "ADMIN");
        assert.deepStrictEqual(n.recipients.map((r) => r.userId), [seed.userA.userId]);
        assert.strictEqual(n.notifType, "TRANSACTIONAL");
      }
      assert.strictEqual(await unreadFor(seed.userB.userId), 0);
      assert.strictEqual(await unreadFor(seed.userC.userId), 0);
    });

    await test("syncing again creates nothing new; concurrent syncs create no duplicates", async () => {
      const before = (await titlesFor(seed.userA.userId)).length;
      assert.strictEqual((await sync()).created, 0);
      await Promise.all([sync(), sync(), sync(), sync()]);
      assert.strictEqual((await titlesFor(seed.userA.userId)).length, before);
    });

    await test("the notifications endpoint refreshes the reminders, throttled, and returns them newest first with an unread count", async () => {
      const res = await request("GET", "/api/students/notifications", { token: a });
      expectStatus(res, 200);
      const d = res.json.data;
      assert.ok(d.unreadCount >= 5);
      assert.ok(d.notifications.length >= 5);
      assert.deepStrictEqual(
        d.notifications.map((n) => n.createdAt),
        [...d.notifications.map((n) => n.createdAt)].sort().reverse()
      );
      const n = d.notifications[0];
      for (const key of ["id", "title", "message", "notifType", "targetType", "targetId", "isRead", "createdAt"]) assert.ok(key in n, key);
      // another student's list is theirs alone: B only hears about the quiz of B's own course
      const other = await request("GET", "/api/students/notifications", { token: b });
      const reminders = other.json.data.notifications.filter((x) => /^(PAYMENT|QUIZ)_/.test(x.targetType || ""));
      assert.deepStrictEqual(reminders.map((x) => [x.targetType, x.targetId]), [["QUIZ_OPEN", seed.qOther.examId]]);
    });

    await test("paying an installment retires its reminder (marked read, not deleted)", async () => {
      await prisma.paymentInstallment.update({ where: { installmentId: seed.i.today.installmentId }, data: { status: "PAID" } });
      const res = await sync();
      assert.ok(res.retired >= 1);
      const all = await titlesFor(seed.userA.userId);
      assert.ok(all.includes(`PAYMENT_URGENT:${seed.i.today.installmentId}:read`));
    });

    await test("a later stage supersedes the earlier one instead of stacking unread reminders", async () => {
      // three weeks later the 'soon' installment is overdue
      const LATER = new Date(Date.now() + 20 * 86400000);
      await sync({ now: LATER });
      const all = await titlesFor(seed.userA.userId);
      assert.ok(all.includes(`PAYMENT_DUE_SOON:${seed.i.soon.installmentId}:read`), "the old stage is retired");
      assert.ok(all.includes(`PAYMENT_OVERDUE:${seed.i.soon.installmentId}`), "the new stage is unread");
    });

    await test("a pending bank slip stops the reminder for that installment", async () => {
      const payment = await prisma.payment.create({
        data: { enrollmentId: seed.eA1.enrollmentId, amount: "6000.00", paymentMethod: "Bank Transfer", transactionRef: `SLP-TEST-${RUN}`, status: "PENDING" },
      });
      await prisma.paymentInstallment.update({ where: { installmentId: seed.i.overdue.installmentId }, data: { paymentId: payment.paymentId } });
      await sync();
      const all = await titlesFor(seed.userA.userId);
      assert.ok(all.includes(`PAYMENT_OVERDUE:${seed.i.overdue.installmentId}:read`));
    });

    await test("reading a reminder and 'mark all as read' work, and only for the signed-in user", async () => {
      const list = await request("GET", "/api/students/notifications", { token: a });
      const firstUnread = list.json.data.notifications.find((n) => !n.isRead);
      if (firstUnread) {
        expectStatus(await request("PATCH", `/api/students/notifications/${firstUnread.id}/read`, { token: b }), 200, "B cannot read it");
        const still = await request("GET", "/api/students/notifications", { token: a });
        assert.strictEqual(still.json.data.notifications.find((n) => n.id === firstUnread.id).isRead, false);
        expectStatus(await request("PATCH", `/api/students/notifications/${firstUnread.id}/read`, { token: a }), 200);
        const after = await request("GET", "/api/students/notifications", { token: a });
        assert.strictEqual(after.json.data.notifications.find((n) => n.id === firstUnread.id).isRead, true);
      }
      expectStatus(await request("POST", "/api/students/notifications/mark-all-read", { token: a }), 200);
      const done = await request("GET", "/api/students/notifications", { token: a });
      assert.strictEqual(done.json.data.unreadCount, 0);
    });

    await test("an administrator gets their own list without any student reminders being created", async () => {
      const before = await prisma.notification.count();
      const res = await request("GET", "/api/students/notifications", { token: admin });
      expectStatus(res, 200);
      assert.strictEqual(await prisma.notification.count(), before);
    });

    console.log("\n=== Student settings (from feat/student_settings) ===");

    await test("public settings: branding, date format and currency, for any signed-in user", async () => {
      const res = await request("GET", "/api/account/system", { token: a });
      expectStatus(res, 200);
      for (const key of ["lmsName", "dateFormat", "timezone", "currencySymbol", "currencyCode", "logoUrl"]) assert.ok(key in res.json.data, key);
      assert.ok(!("payment" in res.json.data) && !("receiptHeader" in res.json.data), "only the safe subset");
    });

    await test("the settings endpoints need a token, and only ever show the signed-in student", async () => {
      for (const p of ["/profile", "/preferences", "/security/sessions", "/export-data"]) {
        expectStatus(await request("GET", `/api/students/settings${p}`), 401, p);
      }
      const mine = await request("GET", "/api/students/settings/profile", { token: a });
      expectStatus(mine, 200);
      assert.strictEqual(mine.json.data.email, seed.userA.email);
      assert.strictEqual(mine.json.data.student.studentCode, `DA-${RUN}`);
      const theirs = await request("GET", "/api/students/settings/profile", { token: b });
      assert.strictEqual(theirs.json.data.email, seed.userB.email);
    });

    await test("profile: the phone number can be changed and reads back", async () => {
      const res = await request("PATCH", "/api/students/settings/profile", { token: a, body: { phone: "+94771234567" } });
      expectStatus(res, 200);
      const back = await request("GET", "/api/students/settings/profile", { token: a });
      assert.strictEqual(back.json.data.phone, "+94771234567");
    });

    await test("password: needs the right current password and a strong new one", async () => {
      const bcrypt = require("bcryptjs");
      await prisma.user.update({ where: { userId: seed.userA.userId }, data: { passwordHash: await bcrypt.hash("OldPass123", 4) } });
      const change = (body) => request("PATCH", "/api/students/settings/security/password", { token: a, body });
      const ok = { currentPassword: "OldPass123", newPassword: "NewPass456", confirmPassword: "NewPass456" };
      assert.ok((await change({ ...ok, currentPassword: "wrong" })).status >= 400, "wrong current password");
      assert.ok((await change({ ...ok, newPassword: "weak", confirmPassword: "weak" })).status >= 400, "weak password");
      expectStatus(await change(ok), 200, "change");
      const row = await prisma.user.findUnique({ where: { userId: seed.userA.userId } });
      assert.ok(await bcrypt.compare("NewPass456", row.passwordHash));
    });

    await test("preferences: theme, date format and reminder switches are saved per student", async () => {
      const save = await request("PATCH", "/api/students/settings/preferences", {
        token: a,
        body: { appearance: { theme: "dark", accentColor: "violet" }, dateTime: { dateFormat: "YYYY-MM-DD" }, notifications: { exams: { examReminder: false } } },
      });
      expectStatus(save, 200);
      const got = await request("GET", "/api/students/settings/preferences", { token: a });
      assert.strictEqual(got.json.data.appearance.theme, "dark");
      assert.strictEqual(got.json.data.appearance.accentColor, "violet");
      assert.strictEqual(got.json.data.dateTime.dateFormat, "YYYY-MM-DD");
      assert.strictEqual(got.json.data.notifications.exams.examReminder, false);
      assert.strictEqual(got.json.data.notifications.exams.upcomingExam, true, "the other switches keep their defaults");
      const other = await request("GET", "/api/students/settings/preferences", { token: b });
      assert.strictEqual(other.json.data.appearance.theme, "light");
    });

    await test("the notification switches on the settings screen control which reminders are created", async () => {
      // student A switched 'exam reminders' off above: an open, unstarted quiz no longer reminds, an upcoming one still does
      const wipe = () => prisma.notification.deleteMany({ where: { targetType: { startsWith: "QUIZ_" }, recipients: { some: { userId: seed.userA.userId } } } });
      await wipe();
      await sync();
      const titles = (await titlesFor(seed.userA.userId)).filter((k) => k.startsWith("QUIZ_"));
      assert.ok(titles.some((k) => k.startsWith("QUIZ_STARTING_SOON")), "heads-up is still on");
      assert.ok(!titles.some((k) => k.startsWith("QUIZ_OPEN")), "open-now reminders are off");
    });

    await test("sessions and data export work for a student", async () => {
      expectStatus(await request("GET", "/api/students/settings/security/sessions", { token: a }), 200);
      const exported = await request("GET", "/api/students/settings/export-data", { token: a });
      expectStatus(exported, 200);
      assert.ok(!/passwordHash|password_hash/.test(exported.text), "an export must never contain the password hash");
    });

    await test("the admin-only settings routes are still closed to students", async () => {
      expectStatus(await request("GET", "/api/admin/settings/system", { token: a }), 403);
      expectStatus(await request("PATCH", "/api/admin/settings/system", { token: a, body: { payment: { currencySymbol: "$" } } }), 403);
    });
  } finally {
    console.warn = origWarn;
    console.error = origError;
    await new Promise((r) => server.close(r));
    await prisma.$disconnect();
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error("Suite crashed:", err);
  process.exit(1);
});

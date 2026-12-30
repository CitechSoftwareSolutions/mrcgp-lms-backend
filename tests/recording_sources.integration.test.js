/**
 * Recording sources (Vimeo, YouTube, Zoom, uploaded file) and how each is protected, end to end against a
 * real LOCAL PostgreSQL database and a stand-in storage server.
 *
 * Run: TEST_DATABASE_URL=postgresql://...@localhost/... npm run test:recording-sources:db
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

const { startFakeStorage } = require("./helpers/fakeStorage");
let app, prisma, createToken;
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
          let json = null;
          try {
            json = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          } catch {
            /* not json */
          }
          resolve({ status: res.statusCode, json });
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
    console.log(`  ❌ ${name}\n     ${err.message}`);
  }
}
const expectStatus = (res, status, label = "") =>
  assert.strictEqual(res.status, status, `${label} expected ${status}, got ${res.status}: ${JSON.stringify(res.json)}`);


const MB = 1024 * 1024;
async function main() {
  const storage = await startFakeStorage();
  Object.assign(process.env, { R2_ENDPOINT: storage.url, R2_ACCOUNT_ID: "test", R2_ACCESS_KEY_ID: "k", R2_SECRET_ACCESS_KEY: "s", R2_BUCKET_NAME: "videos", R2_PUBLIC_BASE_URL: "" });
  app = require("../src/app");
  prisma = require("../src/config/db");
  ({ createToken } = require("../src/middleware/auth.middleware"));
  await new Promise((r) => { server = http.createServer(app).listen(0, "127.0.0.1", r); });
  base = `http://127.0.0.1:${server.address().port}`;

  const RUN = String(Date.now()).slice(-8);
  const mkUser = (tag, role) => prisma.user.create({ data: { fullName: `${tag} ${RUN}`, email: `${tag.toLowerCase()}${RUN}@src.test`, passwordHash: "x", role, status: "ACTIVE" } });
  const admin = await mkUser("Admin", "ADMIN");
  const admin2 = await mkUser("Second", "ADMIN");
  const course = await prisma.course.create({ data: { courseName: `Sources ${RUN}`, price: "1000.00", durationWeeks: 4, status: "ACTIVE" } });
  const mkBatch = (n) => prisma.batch.create({ data: { courseId: course.courseId, batchName: `${n} ${RUN}`, batchType: "CORE_THEORY", startDate: new Date("2027-01-01"), endDate: new Date("2027-06-01"), capacity: 50, status: "ACTIVE", accessStatus: "OPEN" } });
  const batch = await mkBatch("A");
  const otherBatch = await mkBatch("B");
  const mod = await prisma.module.create({ data: { courseId: course.courseId, moduleName: `M ${RUN}`, moduleOrder: 1, status: "ACTIVE" } });
  const mkStudent = async (tag, batchId) => {
    const user = await mkUser(tag, "STUDENT");
    const student = await prisma.student.create({ data: { userId: user.userId, studentCode: `SRC-${tag}-${RUN}` } });
    await prisma.enrollment.create({ data: { studentId: student.studentId, batchId, accessStatus: "OPEN", status: "ACTIVE" } });
    return tokenFor({ userId: user.userId, role: "STUDENT", studentId: student.studentId });
  };
  const mine = await mkStudent("Mine", batch.batchId);
  const outsider = await mkStudent("Outsider", otherBatch.batchId);
  const token = tokenFor({ userId: admin.userId, role: "ADMIN" });
  const token2 = tokenFor({ userId: admin2.userId, role: "ADMIN" });

  const save = (body, t = token) => request("POST", "/api/recordings", { token: t, body: { title: `R ${RUN}`, batch_id: batch.batchId, module_id: mod.moduleId, ...body } });
  const edit = (id, body) => request("PUT", `/api/recordings/${id}`, { token, body });
  const watch = (id, t = mine) => request("GET", `/api/student-portal/recordings/${id}`, { token: t });
  const link = (id, t = mine, q = "") => request("GET", `/api/student-portal/recordings/${id}/link${q}`, { token: t });
  const upload = async (size, { skipLast = false } = {}) => {
    const started = await request("POST", "/api/recordings/uploads", { token, body: { file_name: "Zoom class 1.mp4", file_size: size } });
    expectStatus(started, 201);
    const { part_urls, part_size, upload_token } = started.json.data;
    const file = Buffer.alloc(size, 7);
    for (let i = 0; i < part_urls.length - (skipLast ? 1 : 0); i++) {
      const put = await fetch(part_urls[i], { method: "PUT", body: file.subarray(i * part_size, (i + 1) * part_size) });
      assert.strictEqual(put.status, 200);
    }
    return { upload_token, parts: part_urls.length };
  };

  console.log("\n=== Links ===");
  const YT = "dQw4w9WgXcQ";
  await test("every usual YouTube link saves only the video ID; other pages are refused", async () => {
    for (const l of [`https://www.youtube.com/watch?v=${YT}&t=10s`, `https://youtu.be/${YT}?si=abc`, `youtube.com/live/${YT}`, `https://m.youtube.com/shorts/${YT}`, YT]) {
      const res = await save({ youtube_video_id: l });
      expectStatus(res, 201, l);
      assert.strictEqual(res.json.data.youtube_video_id, YT);
      assert.strictEqual(res.json.data.source, "YOUTUBE");
    }
    for (const l of ["https://youtube.com/@channel", "https://evil.com/watch?v=" + YT, "https://notyoutube.com/watch?v=" + YT]) expectStatus(await save({ youtube_video_id: l }), 400, l);
  });
  const ZOOM = "https://us06web.zoom.us/rec/share/abcDEF123.xyz?startTime=1";
  await test("a Zoom meeting link is refused with a pointer to the batch's live class link", async () => {
    for (const field of ["zoom_url", "vimeo_video_id"]) {
      const res = await save({ [field]: "https://us06web.zoom.us/j/82791297027?pwd=abc", allow_download: true });
      expectStatus(res, 400);
      assert.ok(/live meeting/.test(res.json.message), res.json.message);
    }
    expectStatus(await save({ zoom_url: "https://zoom.us.evil.com/rec/share/x", allow_download: true }), 400);
  });
  let zoomId;
  await test("a Zoom recording is accepted only when downloading is allowed, and cannot be locked later", async () => {
    const no = await save({ zoom_url: ZOOM });
    expectStatus(no, 400);
    assert.ok(/cannot protect/.test(no.json.message));
    const yes = await save({ zoom_url: ZOOM, allow_download: true });
    expectStatus(yes, 201);
    zoomId = yes.json.data.material_id;
    expectStatus(await edit(zoomId, { allow_download: false }), 400);
    expectStatus(await edit(zoomId, { title: "Still fine" }), 200);
  });
  await test("two videos, or none, are refused", async () => {
    expectStatus(await save({ youtube_video_id: YT, vimeo_video_id: "123456789" }), 400);
    expectStatus(await save({}), 400);
  });

  console.log("\n=== Uploaded files ===");
  await test("only playable videos under 2 GB can start an upload, and only for staff", async () => {
    const start = (file_name, file_size, t = token) => request("POST", "/api/recordings/uploads", { token: t, body: { file_name, file_size } });
    expectStatus(await start("a.exe", 10), 400);
    expectStatus(await start("a.mkv", 10), 400);
    expectStatus(await start("mp4", 10), 400);
    expectStatus(await start("a.mp4", 0), 400);
    expectStatus(await start("a.mp4", 2048 * MB), 400);
    expectStatus(await start("a.mp4", 10, mine), 403);
  });
  let fileId;
  await test("a file sent in parts becomes one private recording, protected by default", async () => {
    const size = 33 * MB + 5;
    const up = await upload(size);
    assert.strictEqual(up.parts, 3);
    const res = await save({ upload_token: up.upload_token });
    expectStatus(res, 201);
    fileId = res.json.data.material_id;
    assert.strictEqual(res.json.data.source, "FILE");
    assert.strictEqual(res.json.data.allow_download, false);
    assert.strictEqual(res.json.data.file_url, null);
    assert.strictEqual([...storage.objects.values()][0].body.length, size);
    const row = await prisma.lectureMaterial.findUnique({ where: { materialId: fileId } });
    assert.strictEqual((await fetch(row.fileUrl)).status, 400, "the stored address does not open by itself");
    expectStatus(await save({ upload_token: up.upload_token }), 400, "one upload, one recording");
  });
  await test("an unfinished, forged or borrowed upload is refused; a cancelled one is dropped", async () => {
    const part = await upload(20 * MB, { skipLast: true });
    expectStatus(await save({ upload_token: part.upload_token }), 400, "missing part");
    const full = await upload(1000);
    expectStatus(await save({ upload_token: full.upload_token }, token2), 400, "another admin");
    expectStatus(await save({ upload_token: token }), 400, "a sign-in token");
    expectStatus(await request("GET", "/api/recordings", { token: full.upload_token }), 401, "an upload token is not a sign-in");
    expectStatus(await request("POST", "/api/recordings/uploads/abort", { token, body: { upload_token: full.upload_token } }), 200);
    expectStatus(await save({ upload_token: full.upload_token }), 400, "cancelled");
  });
  await test("students get a 10-minute link, and only in their own batch", async () => {
    const page = await watch(fileId);
    expectStatus(page, 200);
    assert.ok(!JSON.stringify(page.json).includes("127.0.0.1"), "the page data carries no file address");
    const res = await link(fileId);
    expectStatus(res, 200);
    const url = new URL(res.json.data.url);
    assert.strictEqual(url.searchParams.get("X-Amz-Expires"), "600");
    const part = await fetch(url, { headers: { Range: "bytes=0-99" } });
    assert.strictEqual(part.status, 206);
    assert.strictEqual((await part.arrayBuffer()).byteLength, 100);
    expectStatus(await link(fileId, outsider), 404);
    expectStatus(await request("GET", `/api/student-portal/recordings/${fileId}/link`), 401);
  });
  await test("download is refused until staff allow it", async () => {
    expectStatus(await link(fileId, mine, "?download=1"), 403);
    expectStatus(await edit(fileId, { allow_download: true }), 200);
    const res = await link(fileId, mine, "?download=1");
    expectStatus(res, 200);
    assert.ok((await fetch(res.json.data.url)).headers.get("content-disposition").startsWith("attachment"));
    expectStatus(await edit(fileId, { allow_download: false }), 200);
    expectStatus(await link(fileId, mine, "?download=1"), 403);
  });
  await test("the student list and player never carry a file or Zoom address", async () => {
    const list = await request("GET", "/api/student-portal/recordings", { token: mine });
    expectStatus(list, 200);
    const text = JSON.stringify(list.json) + JSON.stringify((await watch(zoomId)).json);
    assert.ok(!text.includes("zoom.us") && !text.includes("127.0.0.1") && !text.includes("file_url"));
    const opened = await link(zoomId, mine, "?download=1");
    expectStatus(opened, 200);
    assert.strictEqual(opened.json.data.url, ZOOM);
  });
  await test("the course page and other material lists do not leak the addresses either", async () => {
    for (const url of [`/api/courses/${course.courseId}`, "/api/students/materials", `/api/materials/${zoomId}`]) {
      const res = await request("GET", url, { token: mine });
      assert.ok(!JSON.stringify(res.json || {}).includes("zoom.us/rec"), url);
    }
  });
  await test("replacing or deleting an uploaded video removes its file, and a new video starts protected", async () => {
    expectStatus(await edit(fileId, { allow_download: true }), 200);
    const before = storage.objects.size;
    const swapped = await edit(fileId, { youtube_video_id: YT });
    expectStatus(swapped, 200);
    assert.strictEqual(swapped.json.data.allow_download, false);
    assert.strictEqual(storage.objects.size, before - 1);
    const back = await edit(fileId, { upload_token: (await upload(500)).upload_token });
    expectStatus(back, 200);
    assert.strictEqual(back.json.data.youtube_video_id, null);
    expectStatus(await request("DELETE", `/api/recordings/${fileId}`, { token }), 200);
    assert.strictEqual(storage.objects.size, before - 1);
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  server.close();
  storage.server.close();
  await prisma.$disconnect();
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error("Suite crashed:", err);
  process.exit(1);
});

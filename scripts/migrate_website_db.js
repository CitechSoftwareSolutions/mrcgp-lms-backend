/**
 * One-off copy of the public website's former database (Neon) into the LMS
 * database, after which the website no longer needs DATABASE_URL.
 *
 *   Website "User"         -> website_users                 (ids kept)
 *   Website "Account"      -> website_accounts              (Google links; OAuth tokens are not copied)
 *   Website "VideoView"    -> website_video_views
 *   Website "Registration" -> website_legacy_registrations  (read-only history; paid ones keep course access)
 *
 * Ids are kept, so existing website sessions, Google sign-ins and the
 * websiteUserId on course registrations keep pointing at the same accounts.
 * Safe to run more than once: rows that already exist are skipped.
 *
 * Usage (from the backend folder, with DATABASE_URL pointing at the LMS database):
 *   SOURCE_DATABASE_URL="postgresql://...neon.tech/mrcgpfasttrack?sslmode=require" node scripts/migrate_website_db.js --dry-run
 *   SOURCE_DATABASE_URL="..." node scripts/migrate_website_db.js
 */

require("dotenv").config();
const { Client } = require("pg");
const prisma = require("../src/config/db");

const DRY_RUN = process.argv.includes("--dry-run");
const BATCH = 500;

async function readSource(client, sql) {
  const { rows } = await client.query(sql);
  return rows;
}

async function insertMany(label, model, rows) {
  if (rows.length === 0) {
    console.log(`  ${label}: nothing to copy`);
    return 0;
  }
  if (DRY_RUN) {
    console.log(`  ${label}: would copy up to ${rows.length} row(s)`);
    return 0;
  }
  let inserted = 0;
  for (let i = 0; i < rows.length; i += BATCH) {
    const result = await prisma[model].createMany({ data: rows.slice(i, i + BATCH), skipDuplicates: true });
    inserted += result.count;
  }
  console.log(`  ${label}: ${inserted} copied, ${rows.length - inserted} already present`);
  return inserted;
}

async function main() {
  const sourceUrl = process.env.SOURCE_DATABASE_URL;
  if (!sourceUrl) {
    console.error("Set SOURCE_DATABASE_URL to the website's former database (the Neon DATABASE_URL).");
    process.exit(1);
  }

  const source = new Client({
    connectionString: sourceUrl,
    ssl: /localhost|127\.0\.0\.1/.test(sourceUrl) ? false : { rejectUnauthorized: false },
  });
  await source.connect();
  console.log(`${DRY_RUN ? "[dry run] " : ""}Copying the website database into the LMS database...`);

  try {
    const users = await readSource(
      source,
      `SELECT "id", "name", "email", "emailVerified", "image", "passwordHash", "createdAt" FROM "User"`
    );
    await insertMany(
      "accounts (website_users)",
      "websiteUser",
      users.map((u) => ({
        id: u.id,
        name: u.name,
        email: String(u.email).trim().toLowerCase(),
        emailVerified: u.emailVerified,
        image: u.image,
        passwordHash: u.passwordHash,
        createdAt: u.createdAt,
      }))
    );

    const accounts = await readSource(source, `SELECT "id", "userId", "provider", "providerAccountId" FROM "Account"`);
    await insertMany(
      "sign-in links (website_accounts)",
      "websiteAccount",
      accounts.map((a) => ({ id: a.id, userId: a.userId, provider: a.provider, providerAccountId: a.providerAccountId }))
    );

    const views = await readSource(source, `SELECT "id", "userId", "courseId", "videoId", "viewedAt" FROM "VideoView"`);
    await insertMany(
      "video views (website_video_views)",
      "websiteVideoView",
      views.map((v) => ({ id: v.id, userId: v.userId, courseId: v.courseId, videoId: v.videoId, viewedAt: v.viewedAt }))
    );

    const regs = await readSource(
      source,
      `SELECT "id", "userId", "firstName", "lastName", "email", "phone", "course", "courseId", "amount", "status", "orderId", "paidAt", "createdAt" FROM "Registration"`
    );
    // A registration whose account no longer exists keeps its history, unlinked
    const userIds = new Set(users.map((u) => u.id));
    await insertMany(
      "registrations (website_legacy_registrations)",
      "websiteLegacyRegistration",
      regs.map((r) => ({
        id: r.id,
        userId: r.userId && userIds.has(r.userId) ? r.userId : null,
        firstName: r.firstName,
        lastName: r.lastName ?? "",
        email: r.email,
        phone: r.phone ?? "",
        course: r.course,
        courseId: r.courseId,
        amount: Number(r.amount),
        status: r.status,
        orderId: r.orderId,
        paidAt: r.paidAt,
        createdAt: r.createdAt,
      }))
    );

    console.log(
      `Source had ${users.length} account(s), ${accounts.length} sign-in link(s), ${views.length} video view(s), ${regs.length} registration(s) (${regs.filter((r) => r.status === "paid").length} paid).`
    );
    console.log(DRY_RUN ? "Dry run finished; nothing was written." : "Done.");
  } finally {
    await source.end();
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Migration failed:", err.message);
    process.exit(1);
  });

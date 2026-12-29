/**
 * Make an existing admin account the super admin.
 *
 *   node scripts/make_super_admin.js someone@example.com
 *
 * Uses DATABASE_URL. The password is not changed; the person signs in again afterwards.
 */
const prisma = require("../src/config/db");

async function main() {
  const email = String(process.argv[2] || "").trim().toLowerCase();
  if (!email) throw new Error("Usage: node scripts/make_super_admin.js <email>");
  const user = await prisma.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } } });
  if (!user) throw new Error(`No account uses ${email}`);
  if (user.role === "SUPER_ADMIN") return console.log(`${email} is already a super admin.`);
  if (user.role !== "ADMIN") throw new Error(`${email} is a ${user.role} account. Only an ADMIN can be promoted.`);
  await prisma.user.update({ where: { userId: user.userId }, data: { role: "SUPER_ADMIN", currentSessionId: null } });
  console.log(`${email} is now a super admin. Sign out and sign in again to see the new pages.`);
}

main().then(() => process.exit(0), (error) => { console.error(error.message); process.exit(1); });

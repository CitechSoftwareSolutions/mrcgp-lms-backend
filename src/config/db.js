const dns = require("dns");
try {
  dns.setDefaultResultOrder("ipv4first");
} catch (_) {
  // Ignore in environments where not supported
}

const { PrismaClient } = require("@prisma/client");
const { PrismaPg } = require("@prisma/adapter-pg");
const { Pool } = require("pg");
const { DATABASE_URL } = require("./env");

if (!DATABASE_URL) {
	throw new Error("DATABASE_URL environment variable is required but was not provided.");
}

// Hosted databases (Neon etc.) need TLS. A database on this machine (local development,
// tests) usually has none, so TLS is only forced for non-local hosts.
const isLocalDatabase = (() => {
	try {
		return ["localhost", "127.0.0.1", "::1", "[::1]"].includes(new URL(DATABASE_URL).hostname);
	} catch {
		return false;
	}
})();

const pool = new Pool({
	connectionString: DATABASE_URL,
	ssl: isLocalDatabase ? false : { rejectUnauthorized: false },
});

const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

module.exports = prisma;
const dns = require("dns");
const net = require("net");
try {
  dns.setDefaultResultOrder("ipv4first");
  // Preferring IPv4 is not enough on its own. Node still races every resolved
  // address (Happy Eyeballs) and only the last attempt is allowed to run to
  // completion, so with IPv4 sorted first the unreachable IPv6 records end up
  // last and hold the connection open until it fails with ETIMEDOUT. Turning
  // the race off makes the IPv4 preference above actually decide the socket.
  net.setDefaultAutoSelectFamily(false);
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
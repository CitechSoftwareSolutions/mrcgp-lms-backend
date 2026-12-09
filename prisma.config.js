require('dotenv/config');
const { defineConfig } = require('prisma/config');

module.exports = defineConfig({
  schema: 'prisma/schema.prisma',
  datasource: {
    // Prisma CLI (migrate, status) only: the app connects through the adapter in
    // src/config/db.js with DATABASE_URL. Migrations take advisory locks, which
    // need a direct session rather than Neon's pooled (PgBouncer) endpoint.
    url: process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL,
  },
});

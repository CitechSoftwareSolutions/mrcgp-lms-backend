-- Extend MaterialType with the two new delivery formats.
--
-- Kept in its own migration on purpose: PostgreSQL will not let a value added by
-- ALTER TYPE ... ADD VALUE be referenced by a statement in the same transaction,
-- and Prisma wraps each migration file in one transaction. The follow-up
-- migration is therefore free to use 'IMAGE' and 'TEXT'.

-- AlterEnum
ALTER TYPE "MaterialType" ADD VALUE IF NOT EXISTS 'IMAGE';

-- AlterEnum
ALTER TYPE "MaterialType" ADD VALUE IF NOT EXISTS 'TEXT';

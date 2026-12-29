-- Staff roles: SUPER_ADMIN (runs the LMS) and MANAGER (only the areas the super admin gives them).
-- Kept in its own migration: PostgreSQL cannot use a new enum value in the transaction that adds it.
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'SUPER_ADMIN' BEFORE 'ADMIN';
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'MANAGER' AFTER 'ADMIN';

ALTER TABLE "users" ADD COLUMN "staff_permissions" TEXT[] DEFAULT ARRAY[]::TEXT[];

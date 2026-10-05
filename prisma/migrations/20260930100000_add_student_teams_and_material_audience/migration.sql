-- Student teams (Online/Physical x Individual/Group) and material audiences.
--
-- Additive only. Existing enrollments were online group students, so they take
-- the ONLINE_GROUP default. Existing materials get an empty audience, which
-- means "every student of the batch", so nobody loses access to anything.

-- CreateEnum
CREATE TYPE "StudentTeam" AS ENUM ('ONLINE_INDIVIDUAL', 'ONLINE_GROUP', 'PHYSICAL_INDIVIDUAL', 'PHYSICAL_GROUP');

-- AlterTable
ALTER TABLE "enrollments" ADD COLUMN     "team" "StudentTeam" NOT NULL DEFAULT 'ONLINE_GROUP';

-- AlterTable
ALTER TABLE "lecture_materials" ADD COLUMN     "audience_teams" "StudentTeam"[] DEFAULT ARRAY[]::"StudentTeam"[];

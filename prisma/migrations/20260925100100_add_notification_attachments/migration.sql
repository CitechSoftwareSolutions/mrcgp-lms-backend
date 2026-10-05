-- Files and links attached to an announcement.
--
-- Managed objects are stored in R2 under the announcements/ prefix and served
-- through an authorized backend route, never as a raw storage URL. LINK rows
-- hold an external address and own no storage object.
--
-- Purely additive: the notifications table is not altered.

-- CreateEnum
CREATE TYPE "AnnouncementAttachmentKind" AS ENUM ('LINK', 'IMAGE', 'PDF', 'DOCUMENT');

-- CreateTable
CREATE TABLE "notification_attachments" (
    "id" SERIAL NOT NULL,
    "notification_id" INTEGER NOT NULL,
    "kind" "AnnouncementAttachmentKind" NOT NULL,
    "file_url" TEXT NOT NULL,
    "file_name" TEXT,
    "file_size_bytes" INTEGER,
    "mime_type" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notification_attachments_notification_id_idx" ON "notification_attachments"("notification_id");

-- AddForeignKey
ALTER TABLE "notification_attachments"
  ADD CONSTRAINT "notification_attachments_notification_id_fkey"
  FOREIGN KEY ("notification_id") REFERENCES "notifications"("notification_id")
  ON DELETE CASCADE ON UPDATE CASCADE;

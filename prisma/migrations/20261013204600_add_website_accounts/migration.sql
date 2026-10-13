-- CreateTable
CREATE TABLE "website_users" (
    "id" TEXT NOT NULL,
    "name" TEXT,
    "email" TEXT NOT NULL,
    "email_verified" TIMESTAMP(3),
    "image" TEXT,
    "password_hash" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "website_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "website_accounts" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_account_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "website_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "website_video_views" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "video_id" TEXT NOT NULL,
    "viewed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "website_video_views_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "website_legacy_registrations" (
    "id" TEXT NOT NULL,
    "user_id" TEXT,
    "first_name" TEXT NOT NULL,
    "last_name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "course" TEXT NOT NULL,
    "course_id" TEXT,
    "amount" DOUBLE PRECISION NOT NULL,
    "status" TEXT NOT NULL,
    "order_id" TEXT,
    "paid_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "website_legacy_registrations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "website_users_email_key" ON "website_users"("email");

-- CreateIndex
CREATE INDEX "website_accounts_user_id_idx" ON "website_accounts"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "website_accounts_provider_provider_account_id_key" ON "website_accounts"("provider", "provider_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "website_video_views_user_id_course_id_video_id_key" ON "website_video_views"("user_id", "course_id", "video_id");

-- CreateIndex
CREATE INDEX "website_legacy_registrations_user_id_status_idx" ON "website_legacy_registrations"("user_id", "status");

-- AddForeignKey
ALTER TABLE "website_accounts" ADD CONSTRAINT "website_accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "website_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "website_video_views" ADD CONSTRAINT "website_video_views_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "website_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "website_legacy_registrations" ADD CONSTRAINT "website_legacy_registrations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "website_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


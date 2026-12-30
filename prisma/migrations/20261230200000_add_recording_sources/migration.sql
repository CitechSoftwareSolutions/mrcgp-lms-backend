-- Recordings can also come from YouTube or a Zoom cloud recording link
ALTER TABLE "lecture_materials" ADD COLUMN "youtube_video_id" TEXT;
ALTER TABLE "lecture_materials" ADD COLUMN "zoom_url" TEXT;

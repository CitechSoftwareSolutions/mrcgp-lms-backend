/**
 * Where a recording's video comes from. Each recording has exactly one source:
 *
 *   VIMEO / YOUTUBE  plays inside the LMS player; only the video ID is stored
 *   FILE             an uploaded file in our private R2 bucket, opened with short-lived signed links
 *   ZOOM             a Zoom cloud recording page. Zoom does not support playing it on other sites, so it opens
 *                    on Zoom, where the LMS cannot protect it. It is only accepted when downloading is allowed.
 */
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const env = require("../config/env");
const prisma = require("../config/db");
const storage = require("./storage.service");
const { BadRequestError } = require("../utils/errors");
const { parseVimeoVideoId } = require("../utils/vimeo");
const { parseYoutubeVideoId, parseZoomLink } = require("../utils/videoLinks");

const INVALID_VIMEO_MESSAGE =
  "That is not a valid Vimeo link. Paste the video's link from Vimeo, e.g. https://vimeo.com/123456789";
const ZOOM_MEETING_MESSAGE =
  "This Zoom link opens a live meeting, not a recording. Save it under Batches, in \"Live class link\". For the recording, upload the video file or paste its Zoom recording link (it contains /rec/).";
const ZOOM_PROTECTION_MESSAGE =
  "A Zoom recording link opens on Zoom, so the LMS cannot protect it. Download the video from Zoom and upload the file here, or allow downloading.";

const MB = 1024 * 1024;
/** The file size column is a 32-bit number, which ends just under 2 GB */
const MAX_UPLOAD_BYTES = 2047 * MB;
const PART_BYTES = 16 * MB;
/** Long enough to send the largest file over a slow connection */
const UPLOAD_TTL_SECS = 6 * 60 * 60;
/** The player asks for a fresh link when one runs out */
const PLAYBACK_TTL_SECS = 10 * 60;

/** Formats browsers can play */
const VIDEO_TYPES = { mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm" };

/** Its own key, so an upload token can never pass as a sign-in token */
const uploadSecret = () => crypto.createHmac("sha256", env.JWT_ACCESS_SECRET).update("recording-upload").digest("hex");

const isBlank = (value) => value === undefined || value === null || String(value).trim() === "";

function sourceOf(m) {
  if (m.vimeoVideoId) return "VIMEO";
  if (m.youtubeVideoId) return "YOUTUBE";
  if (m.zoomUrl) return "ZOOM";
  return m.fileUrl ? "FILE" : null;
}

/** Only our own file and a Zoom page can be offered for download */
const canDownload = (m) => ["FILE", "ZOOM"].includes(sourceOf(m)) && m.allowDownload === true;

async function startUpload({ file_name, file_size }, userId) {
  const name = isBlank(file_name) ? "" : String(file_name).trim().slice(0, 255);
  const mimeType = VIDEO_TYPES[name.split(".").pop().toLowerCase()];
  if (!name.includes(".") || !mimeType) throw new BadRequestError("Choose an MP4, M4V, MOV or WebM video");
  const size = Number(file_size);
  if (!Number.isInteger(size) || size <= 0) throw new BadRequestError("The video file is empty");
  if (size > MAX_UPLOAD_BYTES) throw new BadRequestError("The video must be smaller than 2 GB");

  const partCount = Math.ceil(size / PART_BYTES);
  const { key, uploadId, partUrls } = await storage.startDirectUpload({
    originalname: name,
    mimetype: mimeType,
    partCount,
    folder: "recordings",
    expiresIn: UPLOAD_TTL_SECS,
  });
  // Signed, so a recording can only be given a file that was uploaded for it
  const token = jwt.sign({ key, uploadId, partCount, size, name, mimeType, userId }, uploadSecret(), {
    expiresIn: UPLOAD_TTL_SECS + 60 * 60,
  });
  return { upload_token: token, part_size: PART_BYTES, part_urls: partUrls };
}

function readUploadToken(token, userId) {
  let upload;
  try {
    upload = jwt.verify(String(token), uploadSecret(), { algorithms: ["HS256"] });
  } catch {
    upload = null;
  }
  if (upload?.userId !== userId) {
    throw new BadRequestError("This upload has expired. Choose the video file again.");
  }
  return upload;
}

async function abortUpload(token, userId) {
  await storage.abortDirectUpload(readUploadToken(token, userId));
}

/** The columns of the video a request names, or null when it names none. Nothing is stored yet */
function readVideo(body, userId) {
  const named = ["vimeo_video_id", "youtube_video_id", "zoom_url", "upload_token"].filter((field) => !isBlank(body[field]));
  if (named.length === 0) return null;
  if (named.length > 1) throw new BadRequestError("Give one video: a link or a file, not both");

  const none = {
    vimeoVideoId: null, youtubeVideoId: null, zoomUrl: null,
    fileUrl: null, fileName: null, fileSizeBytes: null, mimeType: null,
  };
  const value = body[named[0]];
  switch (named[0]) {
    case "vimeo_video_id": {
      const vimeoVideoId = parseVimeoVideoId(value);
      if (!vimeoVideoId) throw new BadRequestError(parseZoomLink(value)?.kind === "other" ? ZOOM_MEETING_MESSAGE : INVALID_VIMEO_MESSAGE);
      return { columns: { ...none, vimeoVideoId } };
    }
    case "youtube_video_id": {
      const youtubeVideoId = parseYoutubeVideoId(/^[A-Za-z0-9_-]{11}$/.test(String(value)) ? `https://youtu.be/${value}` : value);
      if (!youtubeVideoId) throw new BadRequestError("That is not a valid YouTube video link");
      return { columns: { ...none, youtubeVideoId } };
    }
    case "zoom_url": {
      const link = parseZoomLink(value);
      if (!link) throw new BadRequestError("That is not a valid Zoom recording link");
      if (link.kind !== "recording") throw new BadRequestError(ZOOM_MEETING_MESSAGE);
      return { columns: { ...none, zoomUrl: link.url } };
    }
    default: {
      const upload = readUploadToken(value, userId);
      return {
        upload,
        columns: {
          ...none,
          fileUrl: storage.fileUrlForKey(upload.key),
          fileName: upload.name,
          fileSizeBytes: upload.size,
          mimeType: upload.mimeType,
        },
      };
    }
  }
}

/** A Zoom page cannot be protected, so it may not be saved as a video that must not be downloaded */
function assertProtectable(columns, allowDownload) {
  if (columns.zoomUrl && !allowDownload) throw new BadRequestError(ZOOM_PROTECTION_MESSAGE);
}

/** Join an uploaded file's parts. Called last, once everything else about the recording is known to be right */
async function finishUpload(video) {
  if (!video?.upload) return;
  const taken = await prisma.lectureMaterial.count({ where: { fileUrl: video.columns.fileUrl } });
  if (taken > 0) throw new BadRequestError("This upload is already saved as a recording");
  const size = await storage.finishDirectUpload(video.upload);
  if (size === null) throw new BadRequestError("The video did not finish uploading. Upload it again.");
  if (size !== video.upload.size) {
    await storage.deleteFile(video.upload.key);
    throw new BadRequestError("The uploaded video is not complete. Upload it again.");
  }
}

/** Remove a recording's stored file, if it has one */
async function removeFile(fileUrl) {
  const key = fileUrl ? storage.extractKeyFromUrl(fileUrl) : null;
  if (key) await storage.deleteFile(key);
}

/** A short-lived link that plays (or, with `download`, saves) an uploaded video */
async function signedFileUrl(m, { download = false } = {}) {
  const key = storage.extractKeyFromUrl(m.fileUrl);
  // Never hand out the stored address itself
  if (!key) return null;
  return await storage.getSignedDownloadUrl({
    key,
    inline: !download,
    ...(download && { downloadFileName: m.fileName || "recording.mp4" }),
    expiresIn: PLAYBACK_TTL_SECS,
  });
}

module.exports = {
  PLAYBACK_TTL_SECS, INVALID_VIMEO_MESSAGE,
  sourceOf, canDownload, startUpload, abortUpload, readVideo, assertProtectable, finishUpload, removeFile, signedFileUrl,
};

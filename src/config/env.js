require("dotenv").config();

module.exports = {
  NODE_ENV: process.env.NODE_ENV || "development",
  PORT: process.env.PORT || 5000,
  DATABASE_URL: process.env.DATABASE_URL,
  JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET,
  JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET,
  R2: {
    ACCOUNT_ID: process.env.R2_ACCOUNT_ID,
    ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID,
    SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY,
    BUCKET_NAME: process.env.R2_BUCKET_NAME,
    PUBLIC_BASE_URL: process.env.R2_PUBLIC_BASE_URL,
    get ENDPOINT() {
      return process.env.R2_ACCOUNT_ID
        ? `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
        : undefined;
    },
  },
  MAX_FILE_SIZE_MB: parseInt(process.env.MAX_FILE_SIZE_MB || "50", 10),
  FRONTEND_URL: process.env.FRONTEND_URL || "http://localhost:3000",
  SMTP: {
    HOST: process.env.SMTP_HOST,
    PORT: parseInt(process.env.SMTP_PORT || "587", 10),
    USER: process.env.SMTP_USER,
    PASS: process.env.SMTP_PASS,
    FROM: process.env.EMAIL_FROM || "MRCGP LMS <no-reply@mrcgplms.com>",
    SECURE: process.env.SMTP_SECURE === "true",
  },
};

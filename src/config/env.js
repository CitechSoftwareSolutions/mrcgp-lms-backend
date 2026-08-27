require("dotenv").config();

module.exports = {
  PORT: Number(process.env.PORT) || 4000,
  API_URL: process.env.API_URL || `http://localhost:${Number(process.env.PORT) || 4000}`,
  CORS_ORIGIN: process.env.CORS_ORIGIN || "http://localhost:3000",
};

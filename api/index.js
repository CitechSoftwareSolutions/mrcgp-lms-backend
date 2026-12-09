// Vercel entry point. Vercel runs this file as a serverless function and passes
// every request to the Express app (vercel.json rewrites all paths here).
// The normal server (src/server.js, Docker) does not use this file.
module.exports = require("../src/app");

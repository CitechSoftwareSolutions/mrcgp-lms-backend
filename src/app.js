const express = require("express");
const cors = require("cors");
const courseRoutes = require("./routes/course.route");
const batchRoutes = require("./routes/batch.route");
const materialRoutes = require("./routes/material.route");
const sessionRoutes = require("./routes/session.route");
const examRoutes = require("./routes/exam.route");

const app = express();

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get("/", (req, res) => {
  res.json({ message: "MRCGP LMS API is running" });
});

// API Routes
app.use("/api/courses", courseRoutes);
app.use("/api/batches", batchRoutes);
app.use("/api/materials", materialRoutes);
app.use("/api/sessions", sessionRoutes);
app.use("/api/exams", examRoutes);

module.exports = app;


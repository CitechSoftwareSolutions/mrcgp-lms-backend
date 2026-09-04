const express = require("express");
const cors = require("cors");
const courseRoutes = require("./routes/course.route");
const batchRoutes = require("./routes/batch.route");
const materialRoutes = require("./routes/material.route");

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

module.exports = app;


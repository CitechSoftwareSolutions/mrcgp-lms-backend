const express = require("express");
const cors = require("cors");
const courseRoutes = require("./routes/course.route");
const studentRoutes = require("./routes/student.route");
const authRoutes = require("./routes/auth.route");

const app = express();

app.use(cors());
app.use(express.json());

app.get("/", (req, res) => {
  res.json({ message: "MRCGP LMS API is running" });
});

// API Routes
app.use("/api/auth", authRoutes);
app.use("/api/courses", courseRoutes);
app.use("/api/students", studentRoutes);

module.exports = app;

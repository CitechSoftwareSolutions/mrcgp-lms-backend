const express = require("express");
const cors = require("cors");
const courseRoutes = require("./routes/course.route");
const paymentRoute = require("./routes/payment.route");
const discountRoute = require("./routes/discount.route");
const batchRoutes = require("./routes/batch.route");
const materialRoutes = require("./routes/material.route");
const studentRoutes = require("./routes/student.route");
const authRoutes = require("./routes/auth.route");
const adminRoutes = require("./routes/admin.route");

const app = express();

app.use(cors());
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));

app.get("/", (req, res) => {
  res.json({ message: "MRCGP LMS API is running" });
});

// API Routes
app.use("/api/auth", authRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/courses", courseRoutes);
app.use("/api/payments", paymentRoute);
app.use("/api/discount-offers", discountRoute);
app.use("/api/batches", batchRoutes);
app.use("/api/materials", materialRoutes);
app.use("/api/students", studentRoutes);

// Global Error Handling Middleware
app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
    return res.status(400).json({
      success: false,
      status: "fail",
      message: "Invalid JSON format in request body",
    });
  }

  const statusCode = err.statusCode || err.status || 500;
  const status = err.status && typeof err.status === "string" ? err.status : (statusCode >= 500 ? "error" : "fail");
  
  const response = {
    success: false,
    status,
    message: err.message || "Internal Server Error",
  };

  if (process.env.NODE_ENV === "development" && statusCode === 500) {
    response.stack = err.stack;
  }

  if (statusCode === 500) {
    console.error(`[Internal Error] 500: ${err.message}`, err.stack);
  } else {
    console.warn(`[Client Warning] ${statusCode}: ${err.message}`);
  }

  res.status(statusCode).json(response);
});

module.exports = app;

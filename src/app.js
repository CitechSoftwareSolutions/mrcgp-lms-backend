const express = require("express");
const cors = require("cors");
const courseRoutes = require("./routes/course.route");
const paymentRoute = require("./routes/payment.route");
const discountRoute = require("./routes/discount.route");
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
app.use("/api/payments", paymentRoute);
app.use("/api/discount-offers", discountRoute);
app.use("/api/batches", batchRoutes);
app.use("/api/materials", materialRoutes);
// Global Error Handling Middleware
app.use((err, req, res, next) => {
  const statusCode = err.statusCode || 500;
  const status = err.status || "error";
  
  const response = {
    status,
    message: err.message || "Internal Server Error",
  };

  // Only expose stacktrace for internal server errors (500) in development mode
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


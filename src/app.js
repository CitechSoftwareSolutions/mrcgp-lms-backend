const express = require("express");
const cors = require("cors");
const questionBankRoutes = require("./routes/questionBank.routes");

const app = express();

app.use(cors());
app.use(express.json());

app.get("/", (req, res) => {
  res.json({ message: "MRCGP LMS API is running" });
});

app.use("/api", questionBankRoutes);

module.exports = app;

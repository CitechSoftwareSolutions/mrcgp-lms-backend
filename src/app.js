const express = require("express");
const cors = require("cors");
const { API_URL } = require("./config/env");
const questionBankRoutes = require("./routes/Questionbank.routes");
const practiceQuestionsRoutes = require("./routes/practiceQuestions.routes");
const coursesRoutes = require("./routes/courses.routes");
const quizzesRoutes = require("./routes/quizzes.routes");
const batchesRoutes = require("./routes/batches.routes");
const studentQuizzesRoutes = require("./routes/studentQuizzes.routes");
const recordingsRoutes = require("./routes/recordings.routes");
const studentRecordingsRoutes = require("./routes/studentRecordings.routes");
const bulkQuestionUploadRoutes = require("./routes/bulkQuestionUpload.routes");
const studentMockExamsRoutes = require("./routes/studentMockExams.routes");
const analyticsRoutes = require("./routes/analytics.routes");

const app = express();

app.use(cors());
app.use(express.json());

app.get("/", (req, res) => {
  res.json({ success: true, data: { service: "MedLMS API", url: API_URL }, message: "API is running" });
});

app.use("/api", coursesRoutes);
app.use("/api", questionBankRoutes);
app.use("/api", practiceQuestionsRoutes);
app.use("/api", studentMockExamsRoutes);
app.use("/api", analyticsRoutes);
app.use("/api/quizzes", quizzesRoutes);
app.use("/api/batches", batchesRoutes);
app.use("/api/students", studentQuizzesRoutes);
app.use("/api/recordings", recordingsRoutes);
app.use("/api/student-portal", studentRecordingsRoutes);
app.use("/api", bulkQuestionUploadRoutes);

module.exports = app;


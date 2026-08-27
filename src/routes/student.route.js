const express = require("express");
const studentController = require("../controllers/student.controller");

const router = express.Router();

// POST /api/students/register - Public student/doctor registration
router.post("/register", studentController.registerStudent);

module.exports = router;


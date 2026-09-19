const express = require("express");
const router = express.Router();
const { listCourses, listCourseModules, listStudentCourses } = require("../controllers/courses.controller");
const { requireOwnStudent } = require("../middleware/studentAccess");

router.get("/courses", listCourses);
router.get("/courses/:course_id/modules", listCourseModules);
router.get("/students/:student_id/courses", ...requireOwnStudent({ params: "student_id" }), listStudentCourses);

module.exports = router;

const express = require("express");
const router = express.Router();
const { listCourses, listCourseModules } = require("../controllers/courses.controller");

router.get("/courses", listCourses);
router.get("/courses/:course_id/modules", listCourseModules);

module.exports = router;

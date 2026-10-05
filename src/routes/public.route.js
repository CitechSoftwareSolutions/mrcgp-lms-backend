const express = require("express");
const freeCourseController = require("../controllers/freeCourse.controller");

// Routes reachable WITHOUT signing in. Everything here must return only data an
// anonymous visitor may see.
const router = express.Router();

// GET /api/public/free-courses - every active free course
router.get("/free-courses", freeCourseController.listPublicFreeCourses);

// GET /api/public/free-courses/:courseId - one active free course
router.get("/free-courses/:courseId", freeCourseController.getPublicFreeCourse);

// GET /api/public/courses/:courseId/cover - redirects to the course's cover image
router.get("/courses/:courseId/cover", freeCourseController.redirectToCover);

module.exports = router;

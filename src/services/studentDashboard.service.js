/**
 * Shapes what the student dashboard shows. Pure: it takes the rows the
 * repository read and returns the response, so it is easy to test.
 *
 * Deliberately not here: payments (the Payments API is the one source of truth
 * for those, and the page reads it), notifications (their own endpoint, shared
 * by every student page), assignments and attendance (not used by the portal).
 */

const MOCK_SOURCE_TITLES = {
  lesson: "Lesson practice",
  mixed_mock: "Mixed mock exam",
  final_mock: "Final mock exam",
};

const percent = (part, whole) => (whole > 0 ? Math.min(100, Math.round((part / whole) * 100)) : 0);

/**
 * @param {object} raw what student.repository.getStudentDashboardData returned
 * @param {Date} [now]
 */
function buildDashboard(raw, now = new Date()) {
  const {
    student,
    enrollments = [],
    materials = [],
    exams = [],
    quizAttempts = [],
    mockAttempts = [],
    finalEligibleCourseIds = new Set(),
  } = raw;

  const materialsByBatch = new Map();
  for (const material of materials) {
    if (!materialsByBatch.has(material.batchId)) materialsByBatch.set(material.batchId, []);
    materialsByBatch.get(material.batchId).push(material);
  }
  const progressOf = (material) => (material.materialProgress && material.materialProgress[0]) || null;

  let totalLessons = 0;
  let completedLessons = 0;

  const courses = enrollments.map((enrollment) => {
    const batch = enrollment.batch || {};
    const course = batch.course || {};
    const lessons = materialsByBatch.get(enrollment.batchId) || [];
    const done = lessons.filter((m) => progressOf(m)?.isCompleted).length;

    totalLessons += lessons.length;
    completedLessons += done;

    // The next lesson is the first unfinished one in curriculum order
    const next = lessons.find((m) => !progressOf(m)?.isCompleted);

    return {
      enrollmentId: enrollment.enrollmentId,
      accessStatus: enrollment.accessStatus,
      status: enrollment.status,
      enrolledAt: enrollment.enrolledAt,
      courseId: course.courseId,
      courseName: course.courseName || "Course",
      description: course.description || "",
      durationWeeks: course.durationWeeks || 0,
      batchId: batch.batchId,
      batchName: batch.batchName || "",
      batchType: batch.batchType || null,
      startDate: batch.startDate || null,
      endDate: batch.endDate || null,
      totalMaterials: lessons.length,
      completedMaterials: done,
      progressPct: percent(done, lessons.length),
      nextMaterial: next
        ? {
            materialId: next.materialId,
            title: next.title,
            moduleName: next.module?.moduleName || "",
            durationSecs: next.durationSecs || 0,
          }
        : null,
    };
  });

  // Continue learning: the lesson the student was last part-way through, else the next one to start
  const openBatchIds = new Set(enrollments.filter((e) => e.accessStatus === "OPEN").map((e) => e.batchId));
  const courseByBatch = new Map(courses.map((c) => [c.batchId, c]));

  let continueLearning = null;
  const inProgress = materials
    .filter((m) => openBatchIds.has(m.batchId))
    .map((m) => ({ material: m, progress: progressOf(m) }))
    .filter(({ progress }) => progress && !progress.isCompleted && progress.watchedSecs > 0)
    .sort((a, b) => new Date(b.progress.updatedAt).getTime() - new Date(a.progress.updatedAt).getTime())[0];

  if (inProgress) {
    const { material, progress } = inProgress;
    const course = courseByBatch.get(material.batchId);
    continueLearning = {
      materialId: material.materialId,
      materialTitle: material.title,
      moduleName: material.module?.moduleName || "",
      courseId: course?.courseId,
      courseName: course?.courseName || "",
      batchName: course?.batchName || "",
      durationSecs: material.durationSecs || 0,
      watchedSecs: progress.watchedSecs || 0,
      hasStarted: true,
    };
  } else {
    const course = courses.find((c) => c.accessStatus === "OPEN" && c.nextMaterial);
    if (course) {
      continueLearning = {
        materialId: course.nextMaterial.materialId,
        materialTitle: course.nextMaterial.title,
        moduleName: course.nextMaterial.moduleName,
        courseId: course.courseId,
        courseName: course.courseName,
        batchName: course.batchName,
        durationSecs: course.nextMaterial.durationSecs,
        watchedSecs: 0,
        hasStarted: false,
      };
    }
  }

  // Upcoming quizzes and exams the student can still take
  const upcomingExams = exams
    .filter((exam) => !exam.endAt || new Date(exam.endAt) >= now)
    .filter((exam) => !exam.examAttempts?.some((a) => a.status === "SUBMITTED" || a.status === "GRADED"))
    .map((exam) => {
      const isFinal = exam.category === "final" || exam.examType === "FINAL";
      const attempt = exam.examAttempts && exam.examAttempts[0];
      const isOpen = new Date(exam.startAt) <= now;
      return {
        examId: exam.examId,
        title: exam.title,
        examType: exam.examType,
        totalMarks: exam.totalMarks,
        durationMins: exam.durationMins,
        startAt: exam.startAt,
        endAt: exam.endAt,
        courseName: exam.batch?.course?.courseName || "",
        batchName: exam.batch?.batchName || "",
        moduleName: exam.module?.moduleName || "",
        state: isOpen ? "OPEN" : "SCHEDULED",
        isEligible: isFinal ? finalEligibleCourseIds.has(exam.batch?.courseId) : true,
        attemptStatus: attempt ? attempt.status : "NOT_ATTEMPTED",
      };
    })
    .slice(0, 5);

  // Recent results: quizzes/exams and the student's own mock exams, newest first
  const results = [];
  for (const attempt of quizAttempts) {
    const exam = attempt.exam || {};
    const total = exam.totalMarks || 0;
    results.push({
      id: `exam-${attempt.attemptId}`,
      type: exam.examType === "QUIZ" ? "QUIZ" : "EXAM",
      title: exam.title || "Quiz",
      courseName: exam.batch?.course?.courseName || "",
      score: attempt.score,
      totalMarks: total,
      percentage: attempt.score !== null && attempt.score !== undefined && total > 0 ? Math.round((attempt.score / total) * 100) : null,
      isPassed: attempt.score !== null && attempt.score !== undefined ? attempt.score >= (exam.passMarks || 0) : null,
      date: attempt.submittedAt || attempt.startedAt,
      quizId: attempt.examId ?? null,
    });
  }
  for (const attempt of mockAttempts) {
    const mock = attempt.mockExam || {};
    const label = MOCK_SOURCE_TITLES[mock.examSource] || "Mock exam";
    results.push({
      id: `mock-${attempt.id}`,
      type: "MOCK",
      title: mock.module?.moduleName ? `${label}: ${mock.module.moduleName}` : label,
      courseName: mock.course?.courseName || "",
      score: attempt.score,
      totalMarks: attempt.totalMarks,
      percentage: attempt.percentage !== null && attempt.percentage !== undefined ? Math.round(attempt.percentage) : null,
      isPassed: attempt.isAboveCutoff ?? null,
      date: attempt.submittedAt || attempt.startedAt,
      attemptId: attempt.id,
    });
  }
  results.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  return {
    studentProfile: {
      studentId: student.studentId,
      studentCode: student.studentCode,
      fullName: student.user?.fullName || "Student",
      email: student.user?.email,
      phone: student.user?.phone,
      profileImage: student.user?.profileImage,
      address: student.address,
      dob: student.dob,
      status: student.user?.status || "ACTIVE",
    },
    summaryMetrics: {
      enrolledCoursesCount: courses.length,
      overallProgressPct: percent(completedLessons, totalLessons),
      completedLessons,
      totalLessons,
      upcomingCount: upcomingExams.length,
    },
    continueLearning,
    courses,
    upcomingExams,
    recentResults: results.slice(0, 5),
  };
}

module.exports = { buildDashboard };

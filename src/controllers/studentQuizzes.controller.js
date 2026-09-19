const prisma = require("../config/db");

/**
 * The student this request is about. The route guard has already proven the
 * signed-in student may act as this id (admins may name any student), so this
 * only loads the record - it never guesses another student.
 */
async function resolveStudent(studentIdInput, req) {
  const studentId = Number(req?.studentId || studentIdInput);
  if (!studentId || isNaN(studentId)) return null;
  return prisma.student.findUnique({ where: { studentId } });
}

/** Batches the student is currently enrolled in AND allowed to use (LMS access open) */
async function openBatchIdsFor(studentId) {
  const enrollments = await prisma.enrollment.findMany({
    where: { studentId, status: { in: ["ACTIVE", "COMPLETED"] }, accessStatus: "OPEN" },
    select: { batchId: true },
  });
  return enrollments.map((e) => e.batchId);
}

// ─── Helper: compute quiz status from dates ───
function computeQuizStatus(exam) {
  const now = new Date();
  if (exam.status === "COMPLETED") return "COMPLETED";
  if (exam.status === "DRAFT") return "DRAFT";
  if (exam.startAt > now) return "SCHEDULED";
  if (exam.startAt <= now && exam.endAt >= now) return "ONGOING";
  return "COMPLETED";
}

/**
 * GET /api/students/:studentId/quizzes
 * List quizzes available to the student with computed status
 */
async function listStudentQuizzes(req, res) {
  try {
    const student = await resolveStudent(req.params.studentId, req);
    if (!student) {
      return res.status(404).json({ success: false, message: "Student profile not found" });
    }
    const studentId = student.studentId;

    // Only quizzes of the batches the student is enrolled in and allowed to use
    const batchIds = studentId ? await openBatchIdsFor(studentId) : [];

    let exams = [];
    if (batchIds.length > 0) {
      exams = await prisma.exam.findMany({
        where: {
          batchId: { in: batchIds },
          status: { in: ["PUBLISHED", "COMPLETED"] },
        },
        include: {
          batch: { select: { batchName: true, courseId: true } },
          module: { select: { moduleName: true } },
          examQuestions: { select: { questionId: true } },
          examAttempts: {
            where: { studentId },
            select: {
              attemptId: true,
              status: true,
              score: true,
              startedAt: true,
              submittedAt: true,
            },
          },
        },
        orderBy: { startAt: "asc" },
      });
    }

    // Fetch FinalMockAccess records for this student to determine final exam eligibility
    let eligibilityMap = new Map();
    if (studentId) {
      const finalMockAccesses = await prisma.finalMockAccess.findMany({
        where: { studentId },
        select: { courseId: true, isEligible: true },
      });
      eligibilityMap = new Map(finalMockAccesses.map((a) => [a.courseId, a.isEligible]));
    }

    const quizzes = exams.map((e) => {
      const status = computeQuizStatus(e);
      const attempt = (e.examAttempts && e.examAttempts[0]) || null;
      const isFinalCategory = e.category === "final" || (e.examType || "").toUpperCase() === "FINAL";
      const courseId = e.batch?.courseId;
      const isEligible = isFinalCategory ? (courseId ? (eligibilityMap.get(courseId) ?? false) : false) : true;

      return {
        quiz_id: e.examId,
        title: e.title,
        batch_name: e.batch?.batchName || "N/A",
        module_name: e.module?.moduleName || (e.category === "final" ? "Final Assessment" : "General"),
        category: e.category || "modular",
        is_eligible: isEligible,
        delivery_mode: e.deliveryMode || "free_navigation",
        questions_count: e.examQuestions ? e.examQuestions.length : 0,
        duration_mins: e.durationMins,
        total_marks: e.totalMarks,
        pass_marks: e.passMarks,
        start_at: e.startAt,
        end_at: e.endAt,
        status,
        attempt: attempt
          ? {
              attempt_id: attempt.attemptId,
              status: attempt.status,
              score: attempt.score,
              started_at: attempt.startedAt,
              submitted_at: attempt.submittedAt,
            }
          : null,
      };
    });

    return res.json({ success: true, data: { quizzes } });
  } catch (error) {
    console.error("listStudentQuizzes error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch quizzes" });
  }
}

/**
 * POST /api/students/:studentId/quizzes/:quizId/start
 * Start a quiz attempt — create ExamAttempt, return questions (no correct answers)
 */
async function startQuizAttempt(req, res) {
  try {
    const student = await resolveStudent(req.params.studentId, req);
    if (!student) {
      return res.status(404).json({ success: false, message: "Student profile not found" });
    }
    const studentId = student.studentId;
    const quizId = Number(req.params.quizId);

    // Check if attempt already exists
    const existing = await prisma.examAttempt.findUnique({
      where: { examId_studentId: { examId: quizId, studentId } },
    });

    if (existing && existing.status === "SUBMITTED") {
      return res.status(400).json({ success: false, message: "Quiz already submitted" });
    }

    // Fetch quiz
    const exam = await prisma.exam.findUnique({
      where: { examId: quizId },
      include: {
        examQuestions: {
          include: {
            question: {
              include: { options: { select: { optionId: true, optionText: true } } },
            },
          },
          orderBy: { questionOrder: "asc" },
        },
      },
    });

    if (!exam) {
      return res.status(404).json({ success: false, message: "Quiz not found" });
    }

    if (exam.status === "DRAFT") {
      return res.status(400).json({ success: false, message: "Quiz is not published yet" });
    }

    if (!existing) {
      // A new attempt needs enrolment with open access, and the quiz must be running now
      const openBatches = await openBatchIdsFor(studentId);
      if (!openBatches.includes(exam.batchId)) {
        return res.status(403).json({ success: false, message: "This quiz is not available to your account" });
      }
      const state = computeQuizStatus(exam);
      if (state === "SCHEDULED") {
        return res.status(400).json({ success: false, message: "This quiz has not started yet" });
      }
      if (state !== "ONGOING") {
        return res.status(400).json({ success: false, message: "This quiz is closed" });
      }
      const isFinal = exam.category === "final" || (exam.examType || "").toUpperCase() === "FINAL";
      if (isFinal) {
        const batch = await prisma.batch.findUnique({ where: { batchId: exam.batchId }, select: { courseId: true } });
        const access = batch
          ? await prisma.finalMockAccess.findUnique({
              where: { studentId_courseId: { studentId, courseId: batch.courseId } },
              select: { isEligible: true },
            })
          : null;
        if (!access?.isEligible) {
          return res.status(403).json({ success: false, message: "You are not yet eligible for this final exam" });
        }
      }
    }

    // Create or reuse attempt
    let attempt = existing;
    if (!attempt) {
      attempt = await prisma.examAttempt.create({
        data: {
          examId: quizId,
          studentId,
          status: "IN_PROGRESS",
        },
      });
    }

    // Return questions without correct answer info
    const questions = exam.examQuestions.map((eq) => ({
      question_id: eq.question.questionId,
      question_order: eq.questionOrder,
      question_text: eq.question.questionText,
      question_type: eq.question.questionType,
      marks: eq.question.marks,
      options: eq.question.options.map((o) => ({
        option_id: o.optionId,
        option_text: o.optionText,
      })),
    }));

    return res.json({
      success: true,
      data: {
        attempt_id: attempt.attemptId,
        quiz_id: exam.examId,
        title: exam.title,
        duration_mins: exam.durationMins,
        total_marks: exam.totalMarks,
        delivery_mode: exam.deliveryMode || "free_navigation",
        started_at: attempt.startedAt,
        end_at: exam.endAt,
        questions,
      },
    });
  } catch (error) {
    console.error("startQuizAttempt error:", error);
    return res.status(500).json({ success: false, message: "Failed to start quiz" });
  }
}

/**
 * GET /api/students/:studentId/quizzes/:quizId/attempt
 * Resume an in-progress attempt — return questions + any saved answers
 */
async function getQuizAttempt(req, res) {
  try {
    const student = await resolveStudent(req.params.studentId, req);
    if (!student) {
      return res.status(404).json({ success: false, message: "Student not found" });
    }
    const studentId = student.studentId;
    const quizId = Number(req.params.quizId);

    let attempt = await prisma.examAttempt.findUnique({
      where: { examId_studentId: { examId: quizId, studentId } },
      include: {
        studentAnswers: {
          select: { questionId: true, selectedOptionId: true, answerText: true },
        },
        exam: {
          include: {
            examQuestions: {
              include: {
                question: {
                  include: { options: { select: { optionId: true, optionText: true } } },
                },
              },
              orderBy: { questionOrder: "asc" },
            },
          },
        },
      },
    });

    if (!attempt) {
      // Auto-start attempt if not found
      attempt = await prisma.examAttempt.create({
        data: {
          examId: quizId,
          studentId,
          status: "IN_PROGRESS",
        },
        include: {
          studentAnswers: {
            select: { questionId: true, selectedOptionId: true, answerText: true },
          },
          exam: {
            include: {
              examQuestions: {
                include: {
                  question: {
                    include: { options: { select: { optionId: true, optionText: true } } },
                  },
                },
                orderBy: { questionOrder: "asc" },
              },
            },
          },
        },
      });
    }

    // Build answers map
    const answersMap = {};
    for (const ans of (attempt.studentAnswers || [])) {
      answersMap[ans.questionId] = {
        selected_option_id: ans.selectedOptionId,
        answer_text: ans.answerText,
      };
    }

    const questions = (attempt.exam?.examQuestions || []).map((eq) => ({
      question_id: eq.question.questionId,
      question_order: eq.questionOrder,
      question_text: eq.question.questionText,
      question_type: eq.question.questionType,
      marks: eq.question.marks,
      options: eq.question.options.map((o) => ({
        option_id: o.optionId,
        option_text: o.optionText,
      })),
      saved_answer: answersMap[eq.question.questionId] || null,
    }));

    return res.json({
      success: true,
      data: {
        attempt_id: attempt.attemptId,
        quiz_id: attempt.exam?.examId || quizId,
        title: attempt.exam?.title || "Assessment",
        duration_mins: attempt.exam?.durationMins || 60,
        total_marks: attempt.exam?.totalMarks || 0,
        delivery_mode: attempt.exam?.deliveryMode || "free_navigation",
        started_at: attempt.startedAt,
        end_at: attempt.exam?.endAt,
        status: attempt.status,
        questions,
      },
    });
  } catch (error) {
    console.error("getQuizAttempt error:", error);
    return res.status(500).json({ success: false, message: "Failed to get attempt" });
  }
}

/**
 * POST /api/students/:studentId/quizzes/:quizId/answer
 * Save a single answer during the quiz (auto-save)
 */
async function saveQuizAnswer(req, res) {
  try {
    const student = await resolveStudent(req.params.studentId, req);
    if (!student) {
      return res.status(404).json({ success: false, message: "Student not found" });
    }
    const studentId = student.studentId;
    const quizId = Number(req.params.quizId);
    const { question_id, selected_option_id, answer_text } = req.body;

    if (!question_id) {
      return res.status(422).json({ success: false, message: "question_id is required" });
    }

    let attempt = await prisma.examAttempt.findUnique({
      where: { examId_studentId: { examId: quizId, studentId } },
    });

    if (!attempt) {
      attempt = await prisma.examAttempt.create({
        data: { examId: quizId, studentId, status: "IN_PROGRESS" },
      });
    }

    if (attempt.status !== "IN_PROGRESS") {
      return res.status(400).json({ success: false, message: "Quiz already completed" });
    }

    // Upsert the answer
    const existing = await prisma.studentAnswer.findFirst({
      where: { attemptId: attempt.attemptId, questionId: Number(question_id) },
    });

    if (existing) {
      await prisma.studentAnswer.update({
        where: { answerId: existing.answerId },
        data: {
          selectedOptionId: selected_option_id ? Number(selected_option_id) : null,
          answerText: answer_text || null,
        },
      });
    } else {
      await prisma.studentAnswer.create({
        data: {
          attemptId: attempt.attemptId,
          questionId: Number(question_id),
          selectedOptionId: selected_option_id ? Number(selected_option_id) : null,
          answerText: answer_text || null,
        },
      });
    }

    return res.json({ success: true, message: "Answer saved" });
  } catch (error) {
    console.error("saveQuizAnswer error:", error);
    return res.status(500).json({ success: false, message: "Failed to save answer" });
  }
}

/**
 * POST /api/students/:studentId/quizzes/:quizId/submit
 * Submit the quiz — auto-grade, compute score
 */
async function submitQuiz(req, res) {
  try {
    const student = await resolveStudent(req.params.studentId, req);
    if (!student) {
      return res.status(404).json({ success: false, message: "Student not found" });
    }
    const studentId = student.studentId;
    const quizId = Number(req.params.quizId);

    const attempt = await prisma.examAttempt.findUnique({
      where: { examId_studentId: { examId: quizId, studentId } },
      include: {
        studentAnswers: true,
        exam: {
          include: {
            examQuestions: {
              include: {
                question: {
                  include: { options: true },
                },
              },
            },
          },
        },
      },
    });

    if (!attempt) {
      return res.status(404).json({ success: false, message: "No attempt found" });
    }
    if (attempt.status === "SUBMITTED" || attempt.status === "GRADED") {
      return res.json({
        success: true,
        data: {
          attempt_id: attempt.attemptId,
          score: attempt.score || 0,
          total_marks: attempt.exam.totalMarks,
          pass_marks: attempt.exam.passMarks,
          passed: (attempt.score || 0) >= attempt.exam.passMarks,
        },
        message: "Quiz already submitted",
      });
    }

    // Build question lookup with correct option
    const questionMap = {};
    for (const eq of attempt.exam.examQuestions) {
      const correctOpt = eq.question.options.find((o) => o.isCorrect);
      questionMap[eq.question.questionId] = {
        marks: eq.question.marks,
        correctOptionId: correctOpt ? correctOpt.optionId : null,
        questionType: eq.question.questionType,
      };
    }

    // Grade each answer
    let totalScore = 0;
    for (const ans of attempt.studentAnswers) {
      const qInfo = questionMap[ans.questionId];
      if (!qInfo) continue;

      let isCorrect = false;
      let marksAwarded = 0;

      if (qInfo.correctOptionId && ans.selectedOptionId) {
        isCorrect = ans.selectedOptionId === qInfo.correctOptionId;
        marksAwarded = isCorrect ? qInfo.marks : 0;
      }

      totalScore += marksAwarded;

      await prisma.studentAnswer.update({
        where: { answerId: ans.answerId },
        data: { isCorrect, marksAwarded },
      });
    }

    // Update attempt
    await prisma.examAttempt.update({
      where: { attemptId: attempt.attemptId },
      data: {
        status: "SUBMITTED",
        submittedAt: new Date(),
        score: totalScore,
      },
    });

    return res.json({
      success: true,
      data: {
        attempt_id: attempt.attemptId,
        score: totalScore,
        total_marks: attempt.exam.totalMarks,
        pass_marks: attempt.exam.passMarks,
        passed: totalScore >= attempt.exam.passMarks,
      },
      message: "Quiz submitted successfully",
    });
  } catch (error) {
    console.error("submitQuiz error:", error);
    return res.status(500).json({ success: false, message: "Failed to submit quiz" });
  }
}

/**
 * GET /api/students/:studentId/quizzes/:quizId/results
 * Get quiz results with full question review
 */
async function getQuizResults(req, res) {
  try {
    const student = await resolveStudent(req.params.studentId, req);
    if (!student) {
      return res.status(404).json({ success: false, message: "Student not found" });
    }
    const studentId = student.studentId;
    const quizId = Number(req.params.quizId);

    const attempt = await prisma.examAttempt.findUnique({
      where: { examId_studentId: { examId: quizId, studentId } },
      include: {
        studentAnswers: {
          include: {
            selectedOption: { select: { optionId: true, optionText: true } },
          },
        },
        exam: {
          select: {
            examId: true,
            title: true,
            totalMarks: true,
            passMarks: true,
            durationMins: true,
            startAt: true,
            category: true,
            module: { select: { moduleName: true } },
            examQuestions: {
              include: {
                question: {
                  include: {
                    options: true,
                    module: { select: { moduleName: true } },
                  },
                },
              },
              orderBy: { questionOrder: "asc" },
            },
          },
        },
      },
    });

    if (!attempt) {
      return res.status(404).json({ success: false, message: "No results found" });
    }

    const answerMap = new Map((attempt.studentAnswers || []).map((a) => [a.questionId, a]));
    const totalQuestions = attempt.exam.examQuestions.length;
    const correctCount = attempt.studentAnswers.filter((a) => a.isCorrect === true).length;
    const incorrectCount = attempt.studentAnswers.filter((a) => a.isCorrect === false).length;
    const unanswered = Math.max(totalQuestions - attempt.studentAnswers.length, 0);

    // Time taken
    let timeTakenSecs = 0;
    if (attempt.startedAt && attempt.submittedAt) {
      timeTakenSecs = Math.floor((new Date(attempt.submittedAt) - new Date(attempt.startedAt)) / 1000);
    }

    // Build question review list covering all questions
    const questionReview = attempt.exam.examQuestions.map((eq) => {
      const q = eq.question;
      const ans = answerMap.get(q.questionId);
      const correctOption = q.options.find((o) => o.isCorrect);
      const selectedOption = ans?.selectedOption || (ans?.selectedOptionId ? q.options.find((o) => o.optionId === ans.selectedOptionId) : null);

      return {
        question_id: q.questionId,
        question_text: q.questionText,
        question_type: q.questionType,
        marks: q.marks,
        marks_awarded: ans?.marksAwarded || 0,
        module_name: q.module?.moduleName || attempt.exam.module?.moduleName || "General",
        is_correct: ans?.isCorrect || false,
        selected_option: selectedOption
          ? { option_id: selectedOption.optionId, option_text: selectedOption.optionText }
          : null,
        correct_option: correctOption
          ? { option_id: correctOption.optionId, option_text: correctOption.optionText }
          : null,
        all_options: q.options.map((o) => ({
          option_id: o.optionId,
          option_text: o.optionText,
          is_correct: o.isCorrect,
        })),
      };
    });

    return res.json({
      success: true,
      data: {
        attempt_id: attempt.attemptId,
        quiz_id: attempt.exam.examId,
        title: attempt.exam.title,
        module_name: attempt.exam.module?.moduleName || "General",
        category: attempt.exam.category,
        total_marks: attempt.exam.totalMarks,
        pass_marks: attempt.exam.passMarks,
        score: attempt.score || 0,
        passed: (attempt.score || 0) >= attempt.exam.passMarks,
        submitted_at: attempt.submittedAt || new Date().toISOString(),
        time_taken_secs: timeTakenSecs,
        total_questions: totalQuestions,
        correct_count: correctCount,
        incorrect_count: incorrectCount,
        unanswered_count: unanswered,
        questions: questionReview,
      },
    });
  } catch (error) {
    console.error("getQuizResults error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch results" });
  }
}

module.exports = {
  listStudentQuizzes,
  startQuizAttempt,
  getQuizAttempt,
  saveQuizAnswer,
  submitQuiz,
  getQuizResults,
};


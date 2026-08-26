const prisma = require("../config/db");

/**
 * POST /api/courses/:course_id/question-bank
 * Creates a new question, and its options if question_type === 'mcq'.
 */
async function createQuestion(req, res) {
    const courseId = Number(req.params.course_id);
    const { question_type, question_text, marks, options, created_by } = req.body;
    const questionType = String(question_type).toUpperCase();

    try {
        const question = await prisma.questionBank.create({
            data: {
                courseId,
                questionType,
                questionText: question_text,
                marks: Number(marks),
                createdBy: Number(created_by),
                status: "ACTIVE",
                options:
                    questionType === "MCQ"
                        ? {
                            create: options.map((opt) => ({
                                optionText: opt.option_text,
                                isCorrect: !!opt.is_correct,
                            })),
                        }
                        : undefined,
            },
            include: { options: true },
        });

        return res.status(201).json({
            success: true,
            data: formatQuestion(question),
            message: "Question added successfully",
        });
    } catch (err) {
        console.error("createQuestion error:", err);
        return res.status(500).json({
            success: false,
            data: null,
            message: "Failed to create question",
        });
    }
}

/**
 * GET /api/courses/:course_id/question-bank?search=&category=&module_id=&type=&difficulty=&page=&limit=
 */
async function listQuestions(req, res) {
    const courseId = Number(req.params.course_id);
    const { search, type } = req.query;
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 20;

    const where = {
        courseId,
        status: "ACTIVE",
        ...(search && { questionText: { contains: search, mode: "insensitive" } }),
        ...(type && { questionType: String(type).toUpperCase() }),
    };

    try {
        const [questions, total] = await Promise.all([
            prisma.questionBank.findMany({
                where,
                include: { options: true },
                skip: (page - 1) * limit,
                take: limit,
                orderBy: { createdAt: "desc" },
            }),
            prisma.questionBank.count({ where }),
        ]);

        return res.json({
            success: true,
            data: questions.map(formatQuestion),
            meta: {
                page,
                limit,
                total,
                total_pages: Math.ceil(total / limit),
            },
        });
    } catch (err) {
        console.error("listQuestions error:", err);
        return res.status(500).json({ success: false, data: null, message: "Failed to fetch questions" });
    }
}

function formatQuestion(q) {
    return {
        question_id: q.questionId,
        course_id: q.courseId,
        question_type: q.questionType,
        question_text: q.questionText,
        marks: q.marks,
        status: q.status,
        created_at: q.createdAt,
        options: q.options?.map((o) => ({
            option_id: o.optionId,
            option_text: o.optionText,
            is_correct: o.isCorrect,
        })),
    };
}

module.exports = { createQuestion, listQuestions };
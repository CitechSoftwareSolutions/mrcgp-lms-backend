const VALID_TYPES = ["mcq", "true_false", "short_answer"];

function validateCreateQuestion(req, res, next) {
    const errors = [];
    const {
        question_type,
        question_text,
        marks,
        options,
        created_by,
    } = req.body;

    if (!question_type || !VALID_TYPES.includes(String(question_type).toLowerCase())) {
        errors.push({ field: "question_type", message: "Invalid question type" });
    }

    if (!question_text || !question_text.trim()) {
        errors.push({ field: "question_text", message: "Question text is required" });
    }

    if (marks === undefined || marks === null || Number(marks) <= 0) {
        errors.push({ field: "marks", message: "Marks must be greater than 0" });
    }

    if (!Number.isInteger(Number(created_by)) || Number(created_by) < 1) {
        errors.push({ field: "created_by", message: "A valid created_by user ID is required" });
    }

    if (String(question_type).toLowerCase() === "mcq") {
        if (!Array.isArray(options) || options.length < 2) {
            errors.push({ field: "options", message: "MCQ questions need at least 2 options" });
        } else {
            const hasCorrect = options.some((o) => o.is_correct === true);
            const hasEmptyText = options.some((o) => !o.option_text || !o.option_text.trim());
            if (!hasCorrect) {
                errors.push({ field: "options", message: "Select a correct answer" });
            }
            if (hasEmptyText) {
                errors.push({ field: "options", message: "All options must have text" });
            }
        }
    }

    if (errors.length > 0) {
        return res.status(422).json({
            success: false,
            data: null,
            message: "Validation failed",
            errors,
        });
    }

    next();
}

module.exports = { validateCreateQuestion };
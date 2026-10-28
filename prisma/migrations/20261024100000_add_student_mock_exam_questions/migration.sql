-- CreateTable
CREATE TABLE "student_mock_exam_questions" (
    "id" SERIAL NOT NULL,
    "mock_exam_id" INTEGER NOT NULL,
    "question_id" INTEGER NOT NULL,
    "question_order" INTEGER NOT NULL,

    CONSTRAINT "student_mock_exam_questions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "student_mock_exam_questions_mock_exam_id_question_order_idx" ON "student_mock_exam_questions"("mock_exam_id", "question_order");

-- CreateIndex
CREATE UNIQUE INDEX "student_mock_exam_questions_mock_exam_id_question_id_key" ON "student_mock_exam_questions"("mock_exam_id", "question_id");

-- AddForeignKey
ALTER TABLE "student_mock_exam_questions" ADD CONSTRAINT "student_mock_exam_questions_mock_exam_id_fkey" FOREIGN KEY ("mock_exam_id") REFERENCES "student_mock_exams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_mock_exam_questions" ADD CONSTRAINT "student_mock_exam_questions_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "question_bank"("question_id") ON DELETE CASCADE ON UPDATE CASCADE;


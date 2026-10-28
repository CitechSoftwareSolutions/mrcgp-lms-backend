-- AlterTable
ALTER TABLE "mock_exams" ADD COLUMN     "exam_duration_mins" INTEGER,
ADD COLUMN     "online_exam" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "pass_mark_percent" INTEGER,
ADD COLUMN     "show_answers_after" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "mock_exam_questions" (
    "id" SERIAL NOT NULL,
    "mock_exam_id" INTEGER NOT NULL,
    "question_id" INTEGER NOT NULL,
    "question_order" INTEGER NOT NULL,

    CONSTRAINT "mock_exam_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mock_exam_sittings" (
    "id" SERIAL NOT NULL,
    "booking_id" INTEGER NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deadline_at" TIMESTAMP(3) NOT NULL,
    "submitted_at" TIMESTAMP(3),
    "score" DOUBLE PRECISION,
    "total_marks" DOUBLE PRECISION,
    "percentage" DOUBLE PRECISION,

    CONSTRAINT "mock_exam_sittings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mock_exam_sitting_answers" (
    "id" SERIAL NOT NULL,
    "sitting_id" INTEGER NOT NULL,
    "question_id" INTEGER NOT NULL,
    "selected_option_id" INTEGER,
    "is_correct" BOOLEAN,
    "answered_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mock_exam_sitting_answers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "mock_exam_questions_mock_exam_id_question_order_idx" ON "mock_exam_questions"("mock_exam_id", "question_order");

-- CreateIndex
CREATE UNIQUE INDEX "mock_exam_questions_mock_exam_id_question_id_key" ON "mock_exam_questions"("mock_exam_id", "question_id");

-- CreateIndex
CREATE UNIQUE INDEX "mock_exam_sittings_booking_id_key" ON "mock_exam_sittings"("booking_id");

-- CreateIndex
CREATE UNIQUE INDEX "mock_exam_sitting_answers_sitting_id_question_id_key" ON "mock_exam_sitting_answers"("sitting_id", "question_id");

-- AddForeignKey
ALTER TABLE "mock_exam_questions" ADD CONSTRAINT "mock_exam_questions_mock_exam_id_fkey" FOREIGN KEY ("mock_exam_id") REFERENCES "mock_exams"("mock_exam_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mock_exam_questions" ADD CONSTRAINT "mock_exam_questions_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "question_bank"("question_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mock_exam_sittings" ADD CONSTRAINT "mock_exam_sittings_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "mock_exam_bookings"("booking_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mock_exam_sitting_answers" ADD CONSTRAINT "mock_exam_sitting_answers_sitting_id_fkey" FOREIGN KEY ("sitting_id") REFERENCES "mock_exam_sittings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mock_exam_sitting_answers" ADD CONSTRAINT "mock_exam_sitting_answers_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "question_bank"("question_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mock_exam_sitting_answers" ADD CONSTRAINT "mock_exam_sitting_answers_selected_option_id_fkey" FOREIGN KEY ("selected_option_id") REFERENCES "question_options"("option_id") ON DELETE SET NULL ON UPDATE CASCADE;


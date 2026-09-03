const XLSX = require("xlsx");
const prisma = require("../config/db");
const { parseQuestionFile, TEMPLATE_COLUMNS } = require("../services/bulkQuestionParser.service");
const { validateQuestionItem } = require("../services/bulkQuestionValidation.service");
const { createQuestionRecord } = require("../services/questionCreation.service");

function itemResponse(item) {
  const errors = Array.isArray(item.validationErrors) ? item.validationErrors : [];
  const warnings = Array.isArray(item.validationWarnings) ? item.validationWarnings : [];
  return { item_id: item.itemId, row_number: item.rowNumber, course_id: item.batch?.courseId || null, question_type: item.questionType, category: item.category, module_id: item.moduleId, module_name: item.moduleName, question_text: item.questionText, marks: item.marks, difficulty: item.difficulty, options: item.optionsJson, model_answer: item.modelAnswer, explanation: item.explanation, validation_errors: errors, validation_warnings: warnings, is_valid: errors.length === 0, is_included: item.isIncluded };
}

async function uploadBulkQuestions(req, res) {
  const courseId = Number(req.params.course_id);
  if (!Number.isInteger(courseId) || courseId < 1) return res.status(422).json({ success: false, data: null, message: "A valid course_id is required" });
  try {
    const parsed = await parseQuestionFile(req.file.buffer, courseId);
    if (parsed.totalRows === 0) return res.status(422).json({ success: false, data: null, message: "The uploaded file contains no parseable question rows" });
    const invalidRows = parsed.totalRows - parsed.validRows;
    const batch = await prisma.$transaction(async (tx) => {
      const createdBatch = await tx.questionBulkUploadBatch.create({ data: { courseId, uploadedBy: Number(req.user?.user_id) || 1, status: "draft", totalRows: parsed.totalRows, validRows: parsed.validRows, invalidRows } });
      for (const item of parsed.items) {
        await tx.questionBulkUploadItem.create({ data: { batchId: createdBatch.batchId, rowNumber: item.row_number, questionType: item.question_type, category: item.category, moduleId: item.module_id, moduleName: item.module_name, questionText: item.question_text, marks: item.marks, difficulty: item.difficulty, optionsJson: item.options, modelAnswer: item.model_answer, explanation: item.explanation, validationErrors: item.validation_errors, validationWarnings: item.validation_warnings } });
      }
      return createdBatch;
    });
    return res.status(201).json({ success: true, data: { batch_id: batch.batchId, total_rows: parsed.totalRows, valid_rows: parsed.validRows, invalid_rows: invalidRows } });
  } catch (error) {
    console.error("uploadBulkQuestions error:", error);
    return res.status(500).json({ success: false, data: null, message: "Failed to parse and stage question upload" });
  }
}

async function getBulkUploadItems(req, res) {
  const batchId = Number(req.params.batch_id);
  const items = await prisma.questionBulkUploadItem.findMany({ where: { batchId }, include: { batch: true }, orderBy: { rowNumber: "asc" } });
  if (items.length === 0) return res.status(404).json({ success: false, data: null, message: "Bulk upload batch not found or empty" });
  if (req.query.all === "true") return res.json({ success: true, data: { items: items.map(itemResponse), total_items: items.length } });
  const currentIndex = Math.max(0, Math.min(Number(req.query.index) || 0, items.length - 1));
  return res.json({ success: true, data: { item: itemResponse(items[currentIndex]), current_index: currentIndex, total_items: items.length } });
}

async function updateBulkUploadItem(req, res) {
  const itemId = Number(req.params.item_id);
  const item = await prisma.questionBulkUploadItem.findUnique({ where: { itemId }, include: { batch: true } });
  if (!item) return res.status(404).json({ success: false, data: null, message: "Bulk upload item not found" });
  if (item.batch.status !== "draft") return res.status(409).json({ success: false, data: null, message: "Published batches cannot be edited" });
  const validated = await validateQuestionItem(req.body || {}, item.batch.courseId);
  const updated = await prisma.questionBulkUploadItem.update({ where: { itemId }, data: { questionType: validated.question_type, category: validated.category, moduleId: validated.module_id, moduleName: validated.module_name, questionText: validated.question_text, marks: validated.marks, difficulty: validated.difficulty, optionsJson: validated.options, modelAnswer: validated.model_answer, explanation: validated.explanation, validationErrors: validated.validation_errors, validationWarnings: validated.validation_warnings }, include: { batch: true } });
  await refreshBatchCounts(item.batchId);
  return res.json({ success: true, data: itemResponse(updated) });
}

async function excludeBulkUploadItem(req, res) {
  const itemId = Number(req.params.item_id);
  const item = await prisma.questionBulkUploadItem.findUnique({ where: { itemId }, include: { batch: true } });
  if (!item) return res.status(404).json({ success: false, data: null, message: "Bulk upload item not found" });
  if (item.batch.status !== "draft") return res.status(409).json({ success: false, data: null, message: "Published batches cannot be changed" });
  const updated = await prisma.questionBulkUploadItem.update({ where: { itemId }, data: { isIncluded: Boolean(req.body?.is_included) }, include: { batch: true } });
  return res.json({ success: true, data: itemResponse(updated) });
}

async function publishBulkUpload(req, res) {
  const batchId = Number(req.params.batch_id);
  const batch = await prisma.questionBulkUploadBatch.findUnique({ where: { batchId }, include: { items: { where: { isIncluded: true }, orderBy: { rowNumber: "asc" } } } });
  if (!batch) return res.status(404).json({ success: false, data: null, message: "Bulk upload batch not found" });
  if (batch.status !== "draft") return res.status(409).json({ success: false, data: null, message: "This batch has already been published" });
  const invalidRows = batch.items.filter((item) => Array.isArray(item.validationErrors) && item.validationErrors.length > 0).map((item) => item.rowNumber);
  if (invalidRows.length) return res.status(422).json({ success: false, data: { row_numbers: invalidRows }, message: `${invalidRows.length} included question(s) still need fixes` });
  try {
    await prisma.$transaction(async (tx) => {
      for (const item of batch.items) await createQuestionRecord(tx, { course_id: batch.courseId, module_id: item.moduleId, category: item.category, question_type: item.questionType, question_text: item.questionText, marks: item.marks, created_by: Number(req.user?.user_id) || 1, options: item.optionsJson });
      await tx.questionBulkUploadBatch.update({ where: { batchId }, data: { status: "published", publishedAt: new Date() } });
    });
    return res.json({ success: true, data: { published_count: batch.items.length, course_id: batch.courseId } });
  } catch (error) {
    console.error("publishBulkUpload error:", error);
    return res.status(500).json({ success: false, data: null, message: "Failed to publish bulk upload" });
  }
}

async function deleteBulkUpload(req, res) {
  const batchId = Number(req.params.batch_id);
  const batch = await prisma.questionBulkUploadBatch.findUnique({ where: { batchId } });
  if (!batch) return res.status(404).json({ success: false, data: null, message: "Bulk upload batch not found" });
  if (batch.status !== "draft") return res.status(409).json({ success: false, data: null, message: "Published batches cannot be discarded" });
  await prisma.questionBulkUploadBatch.delete({ where: { batchId } });
  return res.json({ success: true, message: "Bulk upload batch discarded" });
}

function downloadBulkUploadTemplate(req, res) {
  const rows = [Object.fromEntries(TEMPLATE_COLUMNS.map((column) => [column, ""])), { question_type: "mcq", category: "modular", module_name: "Cardiology", question_text: "Which treatment is first line?", marks: 1, difficulty: "easy", option_1_text: "Treatment A", option_1_is_correct: "yes", option_2_text: "Treatment B", option_2_is_correct: "no", explanation: "Explain the clinical reasoning." }, { question_type: "short_answer", category: "final", question_text: "What is the target blood pressure?", marks: 1, difficulty: "medium", model_answer: "Less than 140/90 mmHg", explanation: "Use the current guideline target." }];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows, { header: TEMPLATE_COLUMNS }), "Questions");
  res.setHeader("Content-Disposition", "attachment; filename=question-bulk-upload-template.xlsx");
  res.type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet").send(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }));
}

async function refreshBatchCounts(batchId) {
  const items = await prisma.questionBulkUploadItem.findMany({ where: { batchId }, select: { validationErrors: true } });
  const validRows = items.filter((item) => Array.isArray(item.validationErrors) && item.validationErrors.length === 0).length;
  await prisma.questionBulkUploadBatch.update({ where: { batchId }, data: { totalRows: items.length, validRows, invalidRows: items.length - validRows } });
}

module.exports = { uploadBulkQuestions, getBulkUploadItems, updateBulkUploadItem, excludeBulkUploadItem, publishBulkUpload, deleteBulkUpload, downloadBulkUploadTemplate };

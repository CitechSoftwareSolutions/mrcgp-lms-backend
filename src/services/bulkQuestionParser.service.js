const XLSX = require("xlsx");
const { validateQuestionItem } = require("./bulkQuestionValidation.service");

const TEMPLATE_COLUMNS = [
  "question_type", "category", "module_name", "question_text", "marks", "difficulty",
  "option_1_text", "option_1_is_correct", "option_2_text", "option_2_is_correct",
  "option_3_text", "option_3_is_correct", "option_4_text", "option_4_is_correct",
  "option_5_text", "option_5_is_correct", "option_6_text", "option_6_is_correct",
  "model_answer", "explanation",
];

function normalizeHeader(value) {
  return String(value || "").trim().toLowerCase().replace(/\s+/g, "_");
}

function normalizeRow(row) {
  const result = {};
  for (const [key, value] of Object.entries(row)) result[normalizeHeader(key)] = value;
  const options = [];
  for (let index = 1; index <= 6; index += 1) {
    options.push({
      option_text: result[`option_${index}_text`],
      is_correct: [true, "true", "yes", "y", "1", 1].includes(result[`option_${index}_is_correct`]),
    });
  }
  return { ...result, options };
}

async function parseQuestionFile(buffer, courseId) {
  const workbook = XLSX.read(buffer, { type: "buffer" });
  const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!firstSheet) return { items: [], totalRows: 0, validRows: 0 };
  const rows = XLSX.utils.sheet_to_json(firstSheet, { defval: "", raw: true });
  const items = [];
  for (let index = 0; index < rows.length; index += 1) {
    const row = normalizeRow(rows[index]);
    const hasData = Object.entries(row).some(([key, value]) => key !== "options" && String(value).trim() !== "");
    if (!hasData) continue;
    const parsed = await validateQuestionItem(row, courseId);
    items.push({ row_number: index + 2, ...parsed });
  }
  return { items, totalRows: items.length, validRows: items.filter((item) => item.is_valid).length };
}

module.exports = { parseQuestionFile, TEMPLATE_COLUMNS };
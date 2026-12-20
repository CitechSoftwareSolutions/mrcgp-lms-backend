/**
 * Formatted notes (TEXT materials).
 *
 * Admins write notes in a rich text editor, so the body arrives as HTML. Only
 * plain formatting is kept: headings, paragraphs, emphasis, lists, links,
 * dividers and quotes. Scripts, styles, images, frames and event handlers are
 * removed before anything is stored, so a pasted web page cannot run code in a
 * student's browser.
 *
 * Notes written before the editor existed are plain text and stay as they are.
 */
const sanitizeHtml = require("sanitize-html");

const NOTE_HTML_OPTIONS = {
  allowedTags: [
    "h1", "h2", "h3", "h4",
    "p", "br", "hr", "blockquote",
    "strong", "b", "em", "i", "u", "s",
    "ul", "ol", "li",
    "a", "code", "pre",
  ],
  allowedAttributes: { a: ["href", "target", "rel"] },
  allowedSchemes: ["http", "https", "mailto"],
  allowProtocolRelative: false,
  // Links always open in a new tab, and give the other site no handle back
  transformTags: {
    a: sanitizeHtml.simpleTransform("a", { target: "_blank", rel: "noopener noreferrer" }),
  },
  // Drop the contents of these as well as the tags
  nonTextTags: ["style", "script", "textarea", "option", "noscript", "title", "head"],
};

/** True when the body looks like the editor's HTML rather than legacy plain text. */
function isNoteHtml(value) {
  return typeof value === "string" && /<\/?(p|h[1-6]|ul|ol|li|strong|em|br|hr|blockquote|a)\b/i.test(value);
}

/** Keep only safe formatting. Plain-text notes are returned unchanged. */
function sanitizeNote(value) {
  if (!isNoteHtml(value)) return value;
  return sanitizeHtml(value, NOTE_HTML_OPTIONS).trim();
}

const ENTITIES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": " " };

/** Decode the few entities sanitize-html writes. */
function decodeEntities(text) {
  return text.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m) => ENTITIES[m] || m);
}

/**
 * The note as lines for the PDF copy: headings end with ":", list items start
 * with "-" or "1.", which is the format the PDF builder understands.
 */
function noteToPlainText(value) {
  if (!isNoteHtml(value)) return value;
  const clean = sanitizeHtml(value, NOTE_HTML_OPTIONS);
  const lines = [];
  let olCounter = [];
  // Walk the tags in order; text between them belongs to the open block.
  const tokens = clean.split(/(<[^>]+>)/g);
  let buffer = "";
  let prefix = "";
  let isHeading = false;
  const flush = () => {
    const text = decodeEntities(buffer).replace(/\s+/g, " ").trim();
    if (text) lines.push(prefix + text + (isHeading && !text.endsWith(":") ? ":" : ""));
    buffer = "";
    prefix = "";
    isHeading = false;
  };
  for (const token of tokens) {
    const tag = token.match(/^<(\/?)([a-z0-9]+)/i);
    if (!tag) {
      buffer += token;
      continue;
    }
    const closing = tag[1] === "/";
    const name = tag[2].toLowerCase();
    if (name === "ol") {
      if (closing) olCounter.pop();
      else olCounter.push(0);
      flush();
    } else if (name === "ul") {
      flush();
    } else if (name === "li" && !closing) {
      flush();
      if (olCounter.length > 0) {
        olCounter[olCounter.length - 1] += 1;
        prefix = `${olCounter[olCounter.length - 1]}. `;
      } else {
        prefix = "- ";
      }
    } else if (/^h[1-6]$/.test(name)) {
      flush();
      if (!closing) {
        lines.push("");
        isHeading = true;
      }
    } else if (name === "p" || name === "blockquote" || name === "pre" || name === "li") {
      flush();
    } else if (name === "br") {
      flush();
    } else if (name === "hr") {
      flush();
      lines.push("");
    }
  }
  flush();
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** The note's visible text, to check it is not empty. */
function noteVisibleText(value) {
  if (!isNoteHtml(value)) return value || "";
  return decodeEntities(sanitizeHtml(value, { allowedTags: [], allowedAttributes: {} })).trim();
}

module.exports = { isNoteHtml, sanitizeNote, noteToPlainText, noteVisibleText };

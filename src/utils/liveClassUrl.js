const { BadRequestError } = require("./errors");

/**
 * The online class link of a batch (Zoom, Google Meet, Teams...), as entered by staff.
 * Blank means "no link". Anything else must be a plain https address, since students click it.
 * @param {unknown} value
 * @returns {string|null}
 */
function parseLiveClassUrl(value) {
  if (value === undefined || value === null || String(value).trim() === "") return null;
  const text = String(value).trim();
  if (text.length > 1000) throw new BadRequestError("Live class link must be at most 1000 characters");
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new BadRequestError("Live class link must be a valid web address, e.g. https://zoom.us/j/123456789");
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new BadRequestError("Live class link must start with https://, e.g. https://zoom.us/j/123456789");
  }
  return url.toString();
}

module.exports = { parseLiveClassUrl };

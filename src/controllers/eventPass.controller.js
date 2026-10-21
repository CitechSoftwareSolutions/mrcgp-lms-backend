const eventPassService = require("../services/eventPass.service");

/**
 * GET /api/public/event-pass/:token
 * The guest page's data: who the link belongs to and the one session it opens.
 * A made-up and an unknown link both answer 404, so links cannot be probed.
 */
async function getPublicPass(req, res, next) {
  try {
    const data = await eventPassService.resolvePass(req.params.token);
    // The answer depends on the time and on an admin's switch: never cache it
    res.set("Cache-Control", "no-store");
    if (!data) {
      return res.status(404).json({ success: false, message: "This link is not valid" });
    }
    return res.status(200).json({ success: true, message: "Session pass retrieved", data });
  } catch (error) {
    next(error);
  }
}

module.exports = { getPublicPass };

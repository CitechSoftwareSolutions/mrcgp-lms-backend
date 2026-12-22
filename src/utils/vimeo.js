const https = require("https");
/**
 * Recordings are hosted on Vimeo, and only the numeric video ID is stored. Admins paste whatever Vimeo
 * gives them, so the ID is pulled out of any of these:
 *
 *   https://vimeo.com/123456789?share=copy&fl=sv&fe=ci        (the share link)
 *   https://vimeo.com/123456789/abcdef1234                    (unlisted link; the hash is dropped)
 *   https://player.vimeo.com/video/123456789?h=abcdef1234     (embed link)
 *   https://vimeo.com/channels/staffpicks/123456789
 *   https://vimeo.com/groups/name/videos/123456789
 *   https://vimeo.com/manage/videos/123456789
 *   123456789                                                 (the bare ID)
 *
 * Anything else (another site, a Vimeo folder / showcase page, plain text) is not a video reference.
 */

const VIDEO_ID = /^\d{6,15}$/;

/**
 * @param {unknown} input
 * @returns {string|null} the Vimeo video ID, or null when the input does not point at a Vimeo video
 */
function parseVimeoVideoId(input) {
  if (input === undefined || input === null) return null;
  const raw = String(input).trim();
  if (!raw) return null;
  if (VIDEO_ID.test(raw)) return raw;

  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;

  const host = url.hostname.toLowerCase();
  if (host !== "vimeo.com" && !host.endsWith(".vimeo.com")) return null;

  const segments = url.pathname.split("/").filter(Boolean);

  // .../video/ID and .../videos/ID: the ID follows the word (player embeds, groups, manage, showcases)
  for (let i = 0; i < segments.length - 1; i++) {
    if ((segments[i] === "video" || segments[i] === "videos") && VIDEO_ID.test(segments[i + 1])) {
      return segments[i + 1];
    }
  }
  // vimeo.com/ID and vimeo.com/ID/hash: the first path segment is the ID (a hash after it is never used)
  if (VIDEO_ID.test(segments[0] || "")) return segments[0];
  // vimeo.com/channels/name/ID
  if (segments[0] === "channels" && VIDEO_ID.test(segments[2] || "")) return segments[2];

  return null;
}

/**
 * What Vimeo publishes about a video (its oEmbed data), asked on behalf of the LMS site.
 *
 * Vimeo only gives the title, description and thumbnail to sites the video may be embedded on, and it
 * decides that from the Referer header. Browsers do not always send one, so the server asks instead and
 * names the site students watch from: if Vimeo answers, the video will also play for them.
 *
 * @param {string} link the pasted link (kept whole so an unlisted video's privacy code goes with it)
 * @param {string} siteUrl the LMS site, e.g. https://lms.example.com
 * @returns {Promise<{found: boolean, embedAllowed: boolean, title: string|null, description: string|null,
 *   thumbnailUrl: string|null, durationSecs: number|null}>}
 */
async function fetchVimeoDetails(link, siteUrl) {
  const videoId = parseVimeoVideoId(link);
  if (!videoId) return null;
  // A clean link: Vimeo withholds the details when a share link's extras (?share=copy&fl=...) come along.
  // An unlisted video's privacy code (vimeo.com/ID/CODE or ?h=CODE) is kept, since it needs it.
  const hash = unlistedHash(link, videoId);
  const source = `https://vimeo.com/${videoId}${hash ? `/${hash}` : ""}`;
  const url = `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(source)}`;

  let referer;
  try {
    referer = new URL(siteUrl).origin + "/";
  } catch {
    referer = undefined;
  }

  const empty = { found: false, embedAllowed: false, title: null, description: null, thumbnailUrl: null, durationSecs: null };
  // Node's fetch drops the Referer header (a "forbidden" header there), so the request goes through https.
  const { status, body } = await getJson(url, referer ? { Referer: referer } : {});
  if (status !== 200 || !body) return empty;
  const text = (value) => (typeof value === "string" && value.trim() ? value.trim() : null);
  const duration = Number(body.duration);
  return {
    found: true,
    // 403 here means the video may not be embedded on this site
    embedAllowed: Number(body.domain_status_code || 200) < 400,
    title: text(body.title),
    description: text(body.description),
    thumbnailUrl: typeof body.thumbnail_url === "string" && /^https:\/\//.test(body.thumbnail_url) ? body.thumbnail_url : null,
    durationSecs: Number.isFinite(duration) && duration > 0 ? Math.round(duration) : null,
  };
}

/** The privacy code of an unlisted video link, if it has one. */
function unlistedHash(link, videoId) {
  let url;
  try {
    const raw = String(link).trim();
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const fromQuery = url.searchParams.get("h");
  if (fromQuery && /^[a-f0-9]{6,20}$/i.test(fromQuery)) return fromQuery;
  const segments = url.pathname.split("/").filter(Boolean);
  const at = segments.indexOf(videoId);
  const next = at >= 0 ? segments[at + 1] : null;
  return next && /^[a-f0-9]{6,20}$/i.test(next) ? next : null;
}

/** GET a JSON document over https, giving up after 8 seconds. */
function getJson(url, headers) {
  return new Promise((resolve) => {
    const req = https.get(url, { headers, timeout: 8000 }, (res) => {
      let data = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        data += chunk;
        if (data.length > 200000) req.destroy();
      });
      res.on("end", () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(data) });
        } catch {
          resolve({ status: res.statusCode, body: null });
        }
      });
    });
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve({ status: 0, body: null }));
  });
}

module.exports = { parseVimeoVideoId, fetchVimeoDetails };

/** A stand-in for R2, in memory: just the S3 calls recordings use. Refuses unsigned requests, like the real bucket */
const http = require("http");
const crypto = require("crypto");

function startFakeStorage(port = 0) {
  const objects = new Map();
  const uploads = new Map();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://storage");
    const key = decodeURIComponent(url.pathname).split("/").slice(2).join("/");
    const q = url.searchParams;
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, PUT, HEAD", "Access-Control-Allow-Headers": "*" };
      const send = (status, body = "", headers = {}) => { res.writeHead(status, { ...cors, ...headers }); res.end(body); };
      const xml = (body) => send(200, `<?xml version="1.0"?>${body}`, { "Content-Type": "application/xml" });
      if (req.method === "OPTIONS") return send(204);
      const signedAt = q.get("X-Amz-Date");
      if (!req.headers.authorization && !signedAt) return send(400);
      if (signedAt) {
        const t = Date.parse(signedAt.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, "$1-$2-$3T$4:$5:$6Z"));
        if (Date.now() > t + Number(q.get("X-Amz-Expires")) * 1000) return send(403);
        // The checksum of an empty body in an upload link makes R2 refuse the real one
        if (req.method === "PUT" && q.has("x-amz-checksum-crc32")) return send(400);
      }
      const id = q.get("uploadId");
      if (req.method === "POST" && q.has("uploads")) {
        const uploadId = crypto.randomUUID();
        uploads.set(uploadId, { key, type: req.headers["content-type"], parts: new Map() });
        return xml(`<InitiateMultipartUploadResult><Key>${key}</Key><UploadId>${uploadId}</UploadId></InitiateMultipartUploadResult>`);
      }
      if (id) {
        const up = uploads.get(id);
        if (!up || up.key !== key) return send(404, "<Error><Code>NoSuchUpload</Code></Error>", { "Content-Type": "application/xml" });
        if (req.method === "PUT") {
          up.parts.set(Number(q.get("partNumber")), Buffer.concat(chunks));
          return send(200, "", { ETag: `"p${q.get("partNumber")}"` });
        }
        const numbers = [...up.parts.keys()].sort((a, b) => a - b);
        if (req.method === "GET")
          return xml(`<ListPartsResult>${numbers.map((n) => `<Part><PartNumber>${n}</PartNumber><ETag>"p${n}"</ETag></Part>`).join("")}</ListPartsResult>`);
        if (req.method === "DELETE") { uploads.delete(id); return send(204); }
        objects.set(key, { type: up.type, body: Buffer.concat(numbers.map((n) => up.parts.get(n))) });
        uploads.delete(id);
        return xml(`<CompleteMultipartUploadResult><Key>${key}</Key></CompleteMultipartUploadResult>`);
      }
      if (req.method === "DELETE") { objects.delete(key); return send(204); }
      const found = objects.get(key);
      if (!found) return send(404);
      const headers = { "Content-Type": found.type, "Accept-Ranges": "bytes" };
      if (q.get("response-content-disposition")) headers["Content-Disposition"] = q.get("response-content-disposition");
      if (req.method === "HEAD") return send(200, "", { ...headers, "Content-Length": found.body.length });
      const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || "");
      if (!range) return send(200, found.body, headers);
      const end = Math.min(range[2] ? Number(range[2]) : Infinity, found.body.length - 1);
      return send(206, found.body.subarray(Number(range[1]), end + 1), { ...headers, "Content-Range": `bytes ${range[1]}-${end}/${found.body.length}` });
    });
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ server, objects, uploads, url: `http://127.0.0.1:${server.address().port}` })));
}
module.exports = { startFakeStorage };

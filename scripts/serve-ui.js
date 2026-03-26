const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");

const PORT = Number(process.env.PORT || 4311);
const HOST = process.env.HOST || "127.0.0.1";
const ROOT = process.cwd();
const APP_DIR = path.join(ROOT, "app");
const OUTPUT_DIR = path.join(ROOT, "output");
const RESULTS_PATH = path.join(OUTPUT_DIR, "latest-results.json");
const DECISIONS_PATH = path.join(OUTPUT_DIR, "decisions.json");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8"
};

function sendJson(res, statusCode, body) {
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

async function readJson(filePath, fallback) {
  try {
    return JSON.parse(await fs.readFile(filePath, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return fallback;
    throw error;
  }
}

async function serveStatic(reqPath, res) {
  const safePath = reqPath === "/" ? "/index.html" : reqPath;
  const filePath = path.join(APP_DIR, safePath);
  const ext = path.extname(filePath);

  try {
    const file = await fs.readFile(filePath);
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream"
    });
    res.end(file);
  } catch (error) {
    if (error.code === "ENOENT") {
      sendJson(res, 404, { error: "Not found" });
      return;
    }
    sendJson(res, 500, { error: error.message });
  }
}

async function handleApi(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (req.method === "GET" && url.pathname === "/api/results") {
    const results = await readJson(RESULTS_PATH, {
      generatedAt: null,
      vehicle: null,
      results: []
    });
    const decisions = await readJson(DECISIONS_PATH, {});
    sendJson(res, 200, { ...results, decisions });
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/decisions") {
    const chunks = [];
    for await (const chunk of req) {
      chunks.push(chunk);
    }

    const payload = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    const decisions = await readJson(DECISIONS_PATH, {});
    decisions[payload.url] = {
      status: payload.status,
      note: payload.note || "",
      updatedAt: new Date().toISOString()
    };
    await fs.mkdir(OUTPUT_DIR, { recursive: true });
    await fs.writeFile(DECISIONS_PATH, JSON.stringify(decisions, null, 2));
    sendJson(res, 200, { ok: true, decisions });
    return;
  }

  sendJson(res, 404, { error: "Unknown API route" });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname.startsWith("/api/")) {
    try {
      await handleApi(req, res);
    } catch (error) {
      sendJson(res, 500, { error: error.message });
    }
    return;
  }

  await serveStatic(url.pathname, res);
});

server.listen(PORT, HOST, () => {
  console.log(`Scout UI draait op http://${HOST}:${PORT}`);
});

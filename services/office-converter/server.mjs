import { createServer } from "node:http";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Minimal LibreOffice conversion service.
 *
 * Contract (see server/printing/document-renderer.ts):
 *   POST /convert
 *     Content-Type: application/octet-stream
 *     X-File-Name:  <original file name with extension>
 *     X-File-Type:  <mime type>
 *     Authorization: Bearer <token>   (optional; set OFFICE_CONVERTER_TOKEN)
 *     body: raw file bytes
 *   -> 200 application/pdf
 *
 * LibreOffice cannot run several instances against the same user profile, so
 * conversions are serialized and each run gets its own throwaway profile dir.
 */

const PORT = Number.parseInt(process.env.PORT ?? "8080", 10) || 8080;
const TOKEN = process.env.OFFICE_CONVERTER_TOKEN?.trim() ?? "";
const TIMEOUT_MS =
  Math.max(5_000, Number.parseInt(process.env.CONVERT_TIMEOUT_MS ?? "55000", 10) || 55_000);
const MAX_BODY_BYTES =
  Math.max(1, Number.parseInt(process.env.MAX_BODY_BYTES ?? String(200 * 1024 * 1024), 10) ||
    200 * 1024 * 1024);

const SOFFICE_BIN = process.env.SOFFICE_BIN ?? "soffice";

let queue = Promise.resolve();

function enqueue(task) {
  const run = queue.then(task, task);
  // Keep the chain alive even if a task rejects.
  queue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error("Request body too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function sanitizeName(value) {
  const base = (value || "document").split(/[\\/]/).pop() ?? "document";
  const cleaned = base.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 180);
  return cleaned || "document";
}

function extensionForType(mime) {
  switch (mime) {
    case "application/msword":
      return ".doc";
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
      return ".docx";
    case "application/vnd.ms-powerpoint":
      return ".ppt";
    case "application/vnd.openxmlformats-officedocument.presentationml.presentation":
      return ".pptx";
    case "application/vnd.ms-excel":
      return ".xls";
    case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
      return ".xlsx";
    default:
      return "";
  }
}

async function runSoffice(inputDir, outputDir, profileDir, inputName) {
  const args = [
    "--headless",
    "--norestore",
    "--nolockcheck",
    "--nodefault",
    "--nofirststartwizard",
    `-env:UserInstallation=file://${profileDir.replace(/\\/g, "/")}`,
    "--convert-to",
    "pdf",
    "--outdir",
    outputDir,
    join(inputDir, inputName),
  ];

  const { spawn } = await import("node:child_process");
  await new Promise((resolve, reject) => {
    const child = spawn(SOFFICE_BIN, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("LibreOffice conversion timed out."));
    }, TIMEOUT_MS);

    child.stderr?.on("data", (d) => {
      stderr += d.toString();
      if (stderr.length > 8000) stderr = stderr.slice(-8000);
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `LibreOffice exited with code ${code}.`));
    });
  });
}

async function convert(req) {
  const mime = (req.headers["x-file-type"] ?? "").toString();
  const originalName = (req.headers["x-file-name"] ?? "document").toString();
  const headerExt = (/\.([a-z0-9]+)$/i.exec(originalName)?.[0] ?? "").toLowerCase();
  const ext = headerExt || extensionForType(mime);
  const baseName = sanitizeName(originalName).replace(/\.[a-z0-9]+$/i, "");
  const inputName = `${baseName}${ext || ".bin"}`;

  const bytes = await readBody(req);
  if (bytes.length === 0) {
    const error = new Error("Empty request body.");
    error.statusCode = 400;
    throw error;
  }

  const workDir = await mkdtemp(join(tmpdir(), "office-conv-"));
  const inputDir = join(workDir, "in");
  const outputDir = join(workDir, "out");
  const profileDir = join(workDir, "profile");

  try {
    const { mkdir } = await import("node:fs/promises");
    await mkdir(inputDir, { recursive: true });
    await mkdir(outputDir, { recursive: true });
    await mkdir(profileDir, { recursive: true });
    await writeFile(join(inputDir, inputName), bytes);

    await enqueue(() => runSoffice(inputDir, outputDir, profileDir, inputName));

    const outputs = await readdir(outputDir);
    const pdfName = outputs.find((name) => name.toLowerCase().endsWith(".pdf"));
    if (!pdfName) {
      const error = new Error("LibreOffice did not produce a PDF.");
      error.statusCode = 422;
      throw error;
    }
    return await readFile(join(outputDir, pdfName));
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

const server = createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/healthz") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (req.method !== "POST" || req.url !== "/convert") {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found");
    return;
  }

  if (TOKEN) {
    const auth = (req.headers.authorization ?? "").toString();
    if (auth !== `Bearer ${TOKEN}`) {
      res.writeHead(401, { "Content-Type": "text/plain" });
      res.end("Unauthorized");
      return;
    }
  }

  try {
    const pdf = await convert(req);
    res.writeHead(200, {
      "Content-Type": "application/pdf",
      "Content-Length": pdf.length,
    });
    res.end(pdf);
  } catch (error) {
    const status = error?.statusCode ?? 500;
    console.error("Conversion failed:", error?.message ?? error);
    res.writeHead(status, { "Content-Type": "text/plain" });
    res.end(error?.message ?? "Conversion failed");
  }
});

server.listen(PORT, () => {
  console.log(`Office converter listening on :${PORT}`);
});

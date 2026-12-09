import "server-only";

import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { promisify } from "node:util";

import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import sharp from "sharp";

import type { AllowedUploadMimeType } from "@/server/order/order-validation";
import { PrintingError } from "@/server/printing/errors";
import { getPaperDimensionsPt } from "@/server/printing/paper-size";
import type { CanonicalRenderSource } from "@/server/printing/types";

const execFileAsync = promisify(execFile);

const OFFICE_TYPES = new Set<AllowedUploadMimeType>([
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);

const IMAGE_TYPES = new Set<AllowedUploadMimeType>([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const TEXT_TYPES = new Set<AllowedUploadMimeType>(["text/plain", "text/csv"]);

const EXTENSION_BY_TYPE: Partial<Record<AllowedUploadMimeType, string>> = {
  "application/msword": ".doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "application/vnd.ms-powerpoint": ".ppt",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
  "application/vnd.ms-excel": ".xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
};

export type CanonicalDocument = {
  pdfBytes: Uint8Array;
  source: CanonicalRenderSource;
  renderer: string;
};

function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) return false;
  return signature.every((value, index) => bytes[offset + index] === value);
}

function asciiAt(bytes: Uint8Array, offset: number, length: number): string {
  return Buffer.from(bytes.subarray(offset, offset + length)).toString("latin1");
}

function looksLikeText(bytes: Uint8Array): boolean {
  const sample = bytes.subarray(0, Math.min(bytes.length, 8192));
  for (const byte of sample) {
    if (byte === 0) return false;
  }
  return true;
}

export function assertValidFileSignature(
  fileType: AllowedUploadMimeType,
  bytes: Uint8Array
): void {
  const fail = () =>
    new PrintingError(
      "INVALID_FILE_SIGNATURE",
      "The uploaded file does not match its declared file type."
    );

  switch (fileType) {
    case "application/pdf":
      if (!startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) throw fail(); // %PDF-
      return;
    case "image/png":
      if (!startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) throw fail();
      return;
    case "image/jpeg":
      if (!startsWith(bytes, [0xff, 0xd8, 0xff])) throw fail();
      return;
    case "image/webp":
      if (asciiAt(bytes, 0, 4) !== "RIFF" || asciiAt(bytes, 8, 4) !== "WEBP") throw fail();
      return;
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    case "application/vnd.openxmlformats-officedocument.presentationml.presentation":
    case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
      // OOXML files are ZIP archives (PK\x03\x04).
      if (!startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) && !startsWith(bytes, [0x50, 0x4b, 0x05, 0x06]) && !startsWith(bytes, [0x50, 0x4b, 0x07, 0x08])) {
        throw fail();
      }
      return;
    case "application/msword":
    case "application/vnd.ms-powerpoint":
    case "application/vnd.ms-excel":
      // Legacy OLE compound documents.
      if (!startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) throw fail();
      return;
    case "text/plain":
    case "text/csv":
      if (!looksLikeText(bytes)) throw fail();
      return;
    default:
      throw new PrintingError(
        "UNSUPPORTED_DOCUMENT_TYPE",
        "This file type is not supported for printing."
      );
  }
}

export async function renderToCanonicalPdf(params: {
  fileType: AllowedUploadMimeType;
  fileName: string;
  bytes: Uint8Array;
}): Promise<CanonicalDocument> {
  const { fileType, fileName, bytes } = params;

  assertValidFileSignature(fileType, bytes);

  if (fileType === "application/pdf") {
    return { pdfBytes: bytes, source: "pdf", renderer: "passthrough" };
  }

  if (OFFICE_TYPES.has(fileType)) {
    const pdfBytes = await renderOfficeWithLibreOffice({ fileType, fileName, bytes });
    return { pdfBytes, source: "libreoffice", renderer: "libreoffice" };
  }

  if (IMAGE_TYPES.has(fileType)) {
    const pdfBytes = await renderImageToPdf(bytes);
    return { pdfBytes, source: "image", renderer: "sharp+pdf-lib" };
  }

  if (TEXT_TYPES.has(fileType)) {
    const pdfBytes = await renderTextToPdf(bytes);
    return { pdfBytes, source: "text", renderer: "pdf-lib" };
  }

  throw new PrintingError(
    "UNSUPPORTED_DOCUMENT_TYPE",
    "This file type is not supported for printing."
  );
}

const LO_PROFILE_DIR = join(tmpdir(), "xeroxmate-libreoffice-profile");

/**
 * LibreOffice is not safe to run concurrently against the same user profile.
 * Serialize conversions so a single warm profile can be reused (much faster
 * than initializing a fresh profile per document).
 */
let officeQueue: Promise<unknown> = Promise.resolve();

function runOfficeConversion<T>(task: () => Promise<T>): Promise<T> {
  const previous = officeQueue;
  let release!: () => void;
  officeQueue = new Promise<void>((resolve) => {
    release = resolve;
  });
  return previous
    .catch(() => undefined)
    .then(task)
    .finally(() => release());
}

async function renderOfficeWithLibreOffice(params: {
  fileType: AllowedUploadMimeType;
  fileName: string;
  bytes: Uint8Array;
}): Promise<Uint8Array> {
  const bin =
    process.env.LIBREOFFICE_BIN?.trim() ||
    (process.platform === "win32" ? "soffice.exe" : "soffice");
  const timeoutMs = Math.max(
    5_000,
    Number.parseInt(process.env.LIBREOFFICE_TIMEOUT_MS ?? "60000", 10) || 60000
  );

  const workDir = await mkdtemp(join(tmpdir(), "xeroxmate-print-"));
  const outDir = join(workDir, "out");
  const ext = EXTENSION_BY_TYPE[params.fileType] ?? extname(params.fileName) ?? ".bin";

  try {
    await mkdir(outDir, { recursive: true });
    await mkdir(LO_PROFILE_DIR, { recursive: true });

    const inputPath = join(workDir, `input${ext}`);
    await writeFile(inputPath, params.bytes);

    const profileUrl = `file:///${LO_PROFILE_DIR.replace(/\\/g, "/")}`;

    try {
      await runOfficeConversion(() =>
        execFileAsync(
          bin,
          [
            "--headless",
            "--invisible",
            "--norestore",
            "--nodefault",
            "--nologo",
            "--nolockcheck",
            `-env:UserInstallation=${profileUrl}`,
            "--convert-to",
            "pdf",
            "--outdir",
            outDir,
            inputPath,
          ],
          { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, windowsHide: true }
        )
      );
    } catch (error) {
      const err = error as NodeJS.ErrnoException & { killed?: boolean; signal?: string };
      if (err.code === "ENOENT") {
        throw new PrintingError(
          "LIBREOFFICE_UNAVAILABLE",
          "Office document conversion is unavailable because LibreOffice is not installed on the server.",
          { cause: error }
        );
      }
      if (err.killed || err.signal === "SIGTERM") {
        throw new PrintingError(
          "CONVERSION_TIMEOUT",
          "The document took too long to convert. Please try a smaller or simpler file.",
          { cause: error }
        );
      }
      throw new PrintingError(
        "CONVERSION_FAILED",
        "The document could not be converted to PDF.",
        { cause: error }
      );
    }

    const entries = await readdir(outDir);
    const pdfName = entries.find((name) => name.toLowerCase().endsWith(".pdf"));
    if (!pdfName) {
      throw new PrintingError(
        "CONVERSION_FAILED",
        "The document conversion produced no printable output."
      );
    }

    const output = await readFile(join(outDir, pdfName));
    return new Uint8Array(output);
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function renderImageToPdf(bytes: Uint8Array): Promise<Uint8Array> {
  let pngBytes: Buffer;
  let width = 0;
  let height = 0;

  try {
    // Normalize EXIF orientation first, then measure the actual rendered pixels.
    pngBytes = await sharp(bytes, { limitInputPixels: 100_000_000 })
      .rotate()
      .png()
      .toBuffer();
    const info = await sharp(pngBytes).metadata();
    width = info.width ?? 0;
    height = info.height ?? 0;
  } catch (error) {
    throw new PrintingError(
      "IMAGE_DECODE_FAILED",
      "The image could not be decoded. Please upload a valid JPG, PNG, or WebP file.",
      { cause: error }
    );
  }

  if (width < 1 || height < 1) {
    throw new PrintingError("EMPTY_DOCUMENT", "The image has no printable content.");
  }

  // Preserve the image aspect ratio at ~72 DPI, capped so pages stay printable.
  const maxSidePt = 2000;
  const scale = Math.min(1, maxSidePt / Math.max(width, height));
  const pageWidth = Math.max(1, width * scale);
  const pageHeight = Math.max(1, height * scale);

  const pdf = await PDFDocument.create();
  const image = await pdf.embedPng(pngBytes);
  const page = pdf.addPage([pageWidth, pageHeight]);
  page.drawImage(image, { x: 0, y: 0, width: pageWidth, height: pageHeight });

  return pdf.save();
}

const TEXT_FONT_SIZE = 10;
const TEXT_LINE_HEIGHT = 12;
const TEXT_MARGIN = 40;

async function renderTextToPdf(bytes: Uint8Array): Promise<Uint8Array> {
  const raw = new TextDecoder("utf-8", { fatal: false }).decode(bytes).replace(/^\uFEFF/, "");
  const lines = raw.split(/\r\n|\r|\n/);
  if (lines.length === 0 || raw.trim().length === 0) {
    throw new PrintingError("EMPTY_DOCUMENT", "The document has no printable content.");
  }

  const page = getPaperDimensionsPt("A4", "portrait");
  const usableWidth = page.widthPt - TEXT_MARGIN * 2;
  const usableHeight = page.heightPt - TEXT_MARGIN * 2;
  const charWidth = TEXT_FONT_SIZE * 0.6; // Courier is monospaced
  const maxCharsPerLine = Math.max(10, Math.floor(usableWidth / charWidth));
  const maxLinesPerPage = Math.max(1, Math.floor(usableHeight / TEXT_LINE_HEIGHT));

  const wrapped: string[] = [];
  for (const line of lines) {
    const expanded = line.replace(/\t/g, "    ").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
    if (expanded.length === 0) {
      wrapped.push("");
      continue;
    }
    for (let index = 0; index < expanded.length; index += maxCharsPerLine) {
      wrapped.push(expanded.slice(index, index + maxCharsPerLine));
    }
  }

  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Courier);
  const totalPages = Math.ceil(wrapped.length / maxLinesPerPage) || 1;

  for (let pageIndex = 0; pageIndex < totalPages; pageIndex += 1) {
    const pdfPage = pdf.addPage([page.widthPt, page.heightPt]);
    const start = pageIndex * maxLinesPerPage;
    const slice = wrapped.slice(start, start + maxLinesPerPage);
    slice.forEach((line, lineIndex) => {
      const y = page.heightPt - TEXT_MARGIN - (lineIndex + 1) * TEXT_LINE_HEIGHT;
      pdfPage.drawText(sanitizeWinAnsi(line), {
        x: TEXT_MARGIN,
        y,
        size: TEXT_FONT_SIZE,
        font,
        color: rgb(0, 0, 0),
      });
    });
  }

  return pdf.save();
}

/** Replace characters unsupported by the WinAnsi (Courier) encoding. */
function sanitizeWinAnsi(value: string): string {
  let result = "";
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    const printable = (code >= 32 && code <= 126) || (code >= 160 && code <= 255);
    result += printable ? char : "?";
  }
  return result;
}

export function isOfficeMimeType(value: string): boolean {
  return OFFICE_TYPES.has(value as AllowedUploadMimeType);
}

export function isRenderableMimeType(value: string): boolean {
  return (
    value === "application/pdf" ||
    OFFICE_TYPES.has(value as AllowedUploadMimeType) ||
    IMAGE_TYPES.has(value as AllowedUploadMimeType) ||
    TEXT_TYPES.has(value as AllowedUploadMimeType)
  );
}

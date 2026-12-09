import "server-only";

import { strFromU8, unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";

import type { AllowedUploadMimeType } from "@/server/order/order-validation";

const MAX_PAGE_COUNT = 5000;
const LINES_PER_PAGE = 50;
const CHARS_PER_PAGE = 1800;

const OOXML_WORD =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const OOXML_SLIDES =
  "application/vnd.openxmlformats-officedocument.presentationml.presentation";
const OOXML_SHEET =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function clampPageCount(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 1;
  return Math.min(MAX_PAGE_COUNT, Math.max(1, Math.round(value)));
}

function pickPositive(...values: Array<number | null | undefined>): number | null {
  let best = 0;
  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value) && value > best) {
      best = value;
    }
  }
  return best > 0 ? best : null;
}

async function pdfPageCount(bytes: Uint8Array): Promise<number | null> {
  try {
    const doc = await PDFDocument.load(bytes, {
      updateMetadata: false,
      ignoreEncryption: true,
    });
    return doc.getPageCount();
  } catch {
    return null;
  }
}

function readAppXmlPages(
  files: Record<string, Uint8Array>,
  countTag: "Pages" | "Slides"
): number | null {
  const appXml = files["docProps/app.xml"];
  if (!appXml) return null;

  const xml = strFromU8(appXml);
  const match = xml.match(
    new RegExp(`<${countTag}>\\s*(\\d+)\\s*</${countTag}>`, "i")
  );
  if (!match) return null;

  const value = Number.parseInt(match[1], 10);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function wordPageCount(files: Record<string, Uint8Array>): number | null {
  const documentXml = files["word/document.xml"];
  if (!documentXml) return null;

  const xml = strFromU8(documentXml);
  const renderedBreaks = (xml.match(/<w:lastRenderedPageBreak\b/gi) ?? []).length;
  if (renderedBreaks > 0) {
    return renderedBreaks + 1;
  }

  const manualBreaks = (
    xml.match(/<w:br\b[^>]*w:type=(?:"page"|'page')/gi) ?? []
  ).length;
  const breakBefore = (xml.match(/<w:pageBreakBefore\b/gi) ?? []).length;

  if (manualBreaks > 0 || breakBefore > 0) {
    return manualBreaks + breakBefore + 1;
  }

  const text = (xml.match(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gi) ?? [])
    .map((node) => node.replace(/<[^>]+>/g, ""))
    .join("");
  if (text.length > 0) {
    return Math.ceil(text.length / CHARS_PER_PAGE);
  }

  return null;
}

function slidesPageCount(files: Record<string, Uint8Array>): number | null {
  const slides = Object.keys(files).filter((name) =>
    /^ppt\/slides\/slide\d+\.xml$/i.test(name)
  ).length;
  return slides > 0 ? slides : null;
}

function officeDocumentPageCount(
  bytes: Uint8Array,
  kind: "word" | "slides" | "sheet"
): number | null {
  try {
    if (kind === "slides") {
      const files = unzipSync(bytes, {
        filter: (file) => /^ppt\/slides\/slide\d+\.xml$/i.test(file.name),
      });
      return pickPositive(slidesPageCount(files));
    }

    const files = unzipSync(bytes, {
      filter: (file) =>
        file.name === "docProps/app.xml" ||
        (kind === "word" && file.name === "word/document.xml"),
    });

    if (kind === "word") {
      return pickPositive(
        wordPageCount(files),
        readAppXmlPages(files, "Pages")
      );
    }

    return pickPositive(readAppXmlPages(files, "Pages"));
  } catch {
    return null;
  }
}

function textPageCount(bytes: Uint8Array): number {
  try {
    const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    if (!text) return 1;
    const lines = text.split(/\r\n|\r|\n/).length;
    return Math.max(1, Math.ceil(lines / LINES_PER_PAGE));
  } catch {
    return 1;
  }
}

/**
 * Best-effort printable page count for a verified upload.
 *
 * - PDF: exact page count via the embedded page tree.
 * - Word (DOCX): rendered/manual page-break markers in the document body,
 *   cross-checked against the last-saved `<Pages>` value.
 * - PowerPoint (PPTX): number of slide parts (exact).
 * - Excel (XLSX): last-saved `<Pages>` value when available.
 * - Images: a single printed page.
 * - Plain text/CSV: estimated from line count.
 * - Legacy .doc/.ppt/.xls binaries: unknown, treated as one page.
 */
export async function detectPageCount(
  fileType: AllowedUploadMimeType,
  bytes: Uint8Array
): Promise<number> {
  switch (fileType) {
    case "application/pdf":
      return clampPageCount((await pdfPageCount(bytes)) ?? 1);
    case OOXML_WORD:
      return clampPageCount(officeDocumentPageCount(bytes, "word") ?? 1);
    case OOXML_SHEET:
      return clampPageCount(officeDocumentPageCount(bytes, "sheet") ?? 1);
    case OOXML_SLIDES:
      return clampPageCount(officeDocumentPageCount(bytes, "slides") ?? 1);
    case "text/plain":
    case "text/csv":
      return clampPageCount(textPageCount(bytes));
    case "image/jpeg":
    case "image/png":
    case "image/webp":
      return 1;
    case "application/msword":
    case "application/vnd.ms-powerpoint":
    case "application/vnd.ms-excel":
      return 1;
    default: {
      const _exhaustive: never = fileType;
      return _exhaustive;
    }
  }
}

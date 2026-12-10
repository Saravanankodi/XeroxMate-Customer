import "server-only";

import { PDFDocument } from "pdf-lib";

import type { AllowedUploadMimeType } from "@/server/order/order-validation";

const MAX_PAGE_COUNT = 5000;

function clampPageCount(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 1;
  return Math.min(MAX_PAGE_COUNT, Math.max(1, Math.round(value)));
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

/**
 * Best-effort printable page count for a verified upload.
 *
 * - PDF: exact page count via the embedded page tree.
 * - Images: a single printed page.
 */
export async function detectPageCount(
  fileType: AllowedUploadMimeType,
  bytes: Uint8Array
): Promise<number> {
  switch (fileType) {
    case "application/pdf":
      return clampPageCount((await pdfPageCount(bytes)) ?? 1);
    case "image/jpeg":
    case "image/png":
    case "image/webp":
      return 1;
    default: {
      const _exhaustive: never = fileType;
      return _exhaustive;
    }
  }
}

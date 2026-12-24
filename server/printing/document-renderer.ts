import "server-only";

import { PDFDocument } from "pdf-lib";
import sharp from "sharp";

import type { AllowedUploadMimeType } from "@/server/order/order-validation";
import { PrintingError } from "@/server/printing/errors";
import type { CanonicalRenderSource } from "@/server/printing/types";

const IMAGE_TYPES = new Set<AllowedUploadMimeType>([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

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
  const { fileType, bytes } = params;

  assertValidFileSignature(fileType, bytes);

  if (fileType === "application/pdf") {
    return { pdfBytes: bytes, source: "pdf", renderer: "passthrough" };
  }

  if (IMAGE_TYPES.has(fileType)) {
    const pdfBytes = await renderImageToPdf(bytes);
    return { pdfBytes, source: "image", renderer: "sharp+pdf-lib" };
  }

  throw new PrintingError(
    "UNSUPPORTED_DOCUMENT_TYPE",
    "This file type is not supported for printing."
  );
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

export function isRenderableMimeType(value: string): boolean {
  return value === "application/pdf" || IMAGE_TYPES.has(value as AllowedUploadMimeType);
}

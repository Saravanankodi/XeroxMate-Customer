import { PDFDocument } from "pdf-lib";

import { PrintingError } from "@/server/printing/errors";
import {
  detectPaperSize,
  getOrientation,
  ptToMm,
} from "@/server/printing/paper-size";
import {
  type DetectedPaperSize,
  type PageAnalysis,
  PRINTING_MAX_PAGES,
} from "@/server/printing/types";

export function maxPages(): number {
  const raw = Number.parseInt(process.env.PRINTING_MAX_PAGES ?? "", 10);
  return Number.isFinite(raw) && raw > 0 ? raw : PRINTING_MAX_PAGES;
}

export type PdfAnalysisResult = {
  pageCount: number;
  pages: PageAnalysis[];
  detectedPaperSizes: DetectedPaperSize[];
  hasMixedSizes: boolean;
};

/**
 * Analyze a canonical PDF: exact page count plus per-page dimensions, detected
 * paper size, and orientation. Mixed-size documents are preserved per page.
 */
export async function analyzePdf(bytes: Uint8Array): Promise<PdfAnalysisResult> {
  let document: PDFDocument;
  try {
    document = await PDFDocument.load(bytes, {
      updateMetadata: false,
      ignoreEncryption: false,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (/encrypt/i.test(message)) {
      throw new PrintingError(
        "ENCRYPTED_PDF",
        "This PDF is password-protected or encrypted. Please upload an unlocked copy.",
        { cause: error }
      );
    }
    throw new PrintingError(
      "CORRUPT_PDF",
      "This document could not be read as a valid PDF.",
      { cause: error }
    );
  }

  const pageCount = document.getPageCount();
  if (pageCount < 1) {
    throw new PrintingError("EMPTY_DOCUMENT", "The document has no printable pages.");
  }

  const limit = maxPages();
  if (pageCount > limit) {
    throw new PrintingError(
      "EXCESSIVE_PAGE_COUNT",
      `The document has ${pageCount} pages, which exceeds the ${limit}-page limit for online ordering.`
    );
  }

  const pages: PageAnalysis[] = [];
  const sizes = new Set<DetectedPaperSize>();

  document.getPages().forEach((page, index) => {
    const { width, height } = page.getSize();
    const paperSize = detectPaperSize(width, height);
    sizes.add(paperSize);
    pages.push({
      pageNumber: index + 1,
      widthPt: round(width),
      heightPt: round(height),
      widthMm: round(ptToMm(width)),
      heightMm: round(ptToMm(height)),
      paperSize,
      orientation: getOrientation(width, height),
    });
  });

  return {
    pageCount,
    pages,
    detectedPaperSizes: Array.from(sizes),
    hasMixedSizes: sizes.size > 1,
  };
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

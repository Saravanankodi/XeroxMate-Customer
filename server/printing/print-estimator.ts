import "server-only";

import { createHash } from "node:crypto";

import type { AllowedUploadMimeType } from "@/server/order/order-validation";
import {
  findDocumentAnalysisByHash,
  getDocumentAnalysisForUser,
  makeAnalysisId,
  saveDocumentAnalysis,
  SCHEMA_VERSION,
} from "@/server/printing/analysis-repository";
import {
  isRenderableMimeType,
  renderToCanonicalPdf,
} from "@/server/printing/document-renderer";
import { PrintingError } from "@/server/printing/errors";
import { calculatePaperSheets } from "@/server/printing/paper-calculator";
import { getActivePaperPrice } from "@/server/printing/paper-pricing";
import { analyzePdf } from "@/server/printing/pdf-analyzer";
import {
  type DocumentAnalysis,
  type DocumentAnalysisSummary,
  type PaperCalculation,
  type PrintEstimate,
  type PrintingSelection,
  toAnalysisSummary,
} from "@/server/printing/types";
import {
  getUploadedObjectBytes,
  verifyUploadedObject,
} from "@/server/storage/storage-service";

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export type AnalyzeUploadParams = {
  uid: string;
  fileKey: string;
  fileName: string;
  fileType: string;
  fileSize: number;
};

/**
 * Verify an existing upload, render it to a canonical PDF when required, analyze
 * the canonical PDF, and persist the analysis (cached by content hash + owner).
 */
export async function analyzeUpload(
  params: AnalyzeUploadParams
): Promise<DocumentAnalysisSummary> {
  if (!isRenderableMimeType(params.fileType)) {
    throw new PrintingError(
      "UNSUPPORTED_DOCUMENT_TYPE",
      "This file type is not supported for printing."
    );
  }

  let verified: Awaited<ReturnType<typeof verifyUploadedObject>>;
  try {
    verified = await verifyUploadedObject({
      uid: params.uid,
      fileKey: params.fileKey,
      fileName: params.fileName,
      fileType: params.fileType as AllowedUploadMimeType,
      fileSize: params.fileSize,
    });
  } catch (error) {
    throw new PrintingError(
      "UPLOAD_UNVERIFIED",
      error instanceof Error
        ? error.message
        : "The uploaded file could not be verified. Please re-upload it.",
      { cause: error }
    );
  }

  const bytes = await getUploadedObjectBytes({ uid: params.uid, fileKey: verified.fileKey });
  const contentHash = sha256(bytes);

  const cached = await findDocumentAnalysisByHash(
    params.uid,
    contentHash,
    verified.fileKey
  );
  if (cached) {
    return toAnalysisSummary(cached);
  }

  const rendered = await renderToCanonicalPdf({
    fileType: verified.fileType,
    fileName: verified.fileName,
    bytes,
  });

  const analyzed = await analyzePdf(rendered.pdfBytes);

  const analysis: DocumentAnalysis = {
    id: makeAnalysisId(params.uid, contentHash, verified.fileKey),
    uid: params.uid,
    fileKey: verified.fileKey,
    fileName: verified.fileName,
    fileType: verified.fileType,
    fileSize: verified.fileSize,
    contentHash,
    pageCount: analyzed.pageCount,
    pages: analyzed.pages,
    detectedPaperSizes: analyzed.detectedPaperSizes,
    hasMixedSizes: analyzed.hasMixedSizes,
    source: rendered.source,
    renderer: rendered.renderer,
    createdAt: new Date().toISOString(),
    schemaVersion: SCHEMA_VERSION,
  };

  await saveDocumentAnalysis(analysis);
  return toAnalysisSummary(analysis);
}

export type CalculatePrintParams = {
  uid: string;
  selection: PrintingSelection;
};

export async function calculatePrint(params: CalculatePrintParams): Promise<PrintEstimate> {
  const analysis = await getDocumentAnalysisForUser(params.selection.analysisId, params.uid);
  const price = await getActivePaperPrice(params.selection.paperSize);

  if (analysis.pageCount < 1) {
    throw new PrintingError("EMPTY_DOCUMENT", "The document has no printable pages.");
  }

  const calculation = calculatePaperSheets({
    totalPages: analysis.pageCount,
    pagesPerSide: params.selection.pagesPerSide,
    sides: params.selection.sides,
    copies: params.selection.copies,
    wastagePercent: params.selection.wastagePercent,
    pricePerSheet: price.pricePerSheet,
  });

  return {
    analysis: toAnalysisSummary(analysis),
    selection: params.selection,
    calculation,
    pricing: {
      priceId: price.id,
      version: price.version,
      gsm: price.gsm,
      paperType: price.paperType,
      pricePerSheet: price.pricePerSheet,
      currency: "INR",
    },
  };
}

export type DocumentPrintingSnapshot = {
  analysisId: string;
  totalPages: number;
  pages: DocumentAnalysis["pages"];
  detectedPaperSizes: DocumentAnalysis["detectedPaperSizes"];
  hasMixedSizes: boolean;
  selection: PrintingSelection;
  calculation: PaperCalculation;
  pricing: PrintEstimate["pricing"];
};

/**
 * Server-authoritative calculation used when creating orders. Ensures the
 * analysis belongs to the caller, matches the uploaded document, and prices come
 * from the current paper-pricing configuration.
 */
export async function calculateDocumentPrinting(params: {
  uid: string;
  fileKey: string;
  selection: PrintingSelection;
}): Promise<DocumentPrintingSnapshot> {
  const analysis = await getDocumentAnalysisForUser(params.selection.analysisId, params.uid);

  if (analysis.fileKey !== params.fileKey) {
    throw new PrintingError(
      "ANALYSIS_MISMATCH",
      "The document analysis does not match the uploaded file."
    );
  }

  const price = await getActivePaperPrice(params.selection.paperSize);
  const calculation = calculatePaperSheets({
    totalPages: analysis.pageCount,
    pagesPerSide: params.selection.pagesPerSide,
    sides: params.selection.sides,
    copies: params.selection.copies,
    wastagePercent: params.selection.wastagePercent,
    pricePerSheet: price.pricePerSheet,
  });

  return {
    analysisId: analysis.id,
    totalPages: analysis.pageCount,
    pages: analysis.pages,
    detectedPaperSizes: analysis.detectedPaperSizes,
    hasMixedSizes: analysis.hasMixedSizes,
    selection: params.selection,
    calculation,
    pricing: {
      priceId: price.id,
      version: price.version,
      gsm: price.gsm,
      paperType: price.paperType,
      pricePerSheet: price.pricePerSheet,
      currency: "INR",
    },
  };
}

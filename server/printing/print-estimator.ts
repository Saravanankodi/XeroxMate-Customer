import "server-only";

import { createHash } from "node:crypto";

import type { AllowedUploadMimeType } from "@/server/order/order-validation";
import { makeAnalysisId, SCHEMA_VERSION } from "@/server/printing/analysis-identity";
import {
  isRenderableMimeType,
  renderToCanonicalPdf,
} from "@/server/printing/document-renderer";
import { PrintingError } from "@/server/printing/errors";
import { calculatePaperSheets } from "@/server/printing/paper-calculator";
import {
  getShopPricingConfig,
  resolvePaperPrice,
  resolveServicePrice,
  type PaperColorMode,
  type ServiceVariant,
} from "@/server/shop/pricing-repository";
import { analyzePdf } from "@/server/printing/pdf-analyzer";
import {
  type DocumentAnalysis,
  type DocumentAnalysisSummary,
  type PaperCalculation,
  type PrintEstimate,
  type PrintingSelection,
  type ServiceLine,
  toAnalysisSummary,
} from "@/server/printing/types";
import {
  getUploadedObjectBytes,
  type VerifiedUploadObject,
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

type PreparedUpload = {
  verified: VerifiedUploadObject;
  bytes: Uint8Array;
  contentHash: string;
};

async function verifyAndReadUpload(params: AnalyzeUploadParams): Promise<PreparedUpload> {
  if (!isRenderableMimeType(params.fileType)) {
    throw new PrintingError(
      "UNSUPPORTED_DOCUMENT_TYPE",
      "This file type is not supported for printing."
    );
  }

  let verified: VerifiedUploadObject;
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
  return { verified, bytes, contentHash: sha256(bytes) };
}

/**
 * Verify an upload, render it to a canonical PDF when required, and analyze it.
 * Nothing is persisted; the deterministic id comes from the verified bytes.
 */
async function analyzeVerifiedUpload(
  params: AnalyzeUploadParams,
  prepared?: PreparedUpload
): Promise<DocumentAnalysis> {
  const { verified, bytes, contentHash } = prepared ?? (await verifyAndReadUpload(params));

  const rendered = await renderToCanonicalPdf({
    fileType: verified.fileType,
    fileName: verified.fileName,
    bytes,
  });

  const analyzed = await analyzePdf(rendered.pdfBytes);

  return {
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
}

export async function analyzeUpload(
  params: AnalyzeUploadParams
): Promise<DocumentAnalysisSummary> {
  return toAnalysisSummary(await analyzeVerifiedUpload(params));
}

function colorModeFromString(color: string): PaperColorMode {
  const normalized = color.trim().toLowerCase();
  return normalized.includes("color") || normalized.includes("colour") ? "color" : "bw";
}

function roundMoney(amount: number): number {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

function buildServiceLines(params: {
  config: Awaited<ReturnType<typeof getShopPricingConfig>>;
  copies: number;
  binding: string;
  finishing: string;
}): ServiceLine[] {
  const lines: ServiceLine[] = [];

  const add = (variant: ServiceVariant, label: string) => {
    const resolved = resolveServicePrice(params.config, variant, label);
    if (!resolved) return;
    lines.push({
      label,
      variant,
      priceId: resolved.priceId,
      version: resolved.version,
      price: resolved.price,
      quantity: params.copies,
      amount: roundMoney(resolved.price * params.copies),
    });
  };

  add("binding", params.binding);
  add("finishing", params.finishing);
  return lines;
}

function servicesTotal(services: ServiceLine[]): number {
  return roundMoney(services.reduce((sum, line) => sum + line.amount, 0));
}

export type PrintPricingOptions = {
  shopId: string;
  /** Display colour label from settings ("Black & White" / "Colour"). */
  color: string;
  /** Selected binding label, e.g. "Spiral binding". */
  binding: string;
  /** Selected finishing label, e.g. "Document lamination". */
  finishing: string;
};

/**
 * Re-analyze the verified upload for every calculation. The client-supplied id
 * must match the deterministic id derived from the actual stored bytes.
 */
async function loadAnalysisForCalculation(params: AnalyzeUploadParams & {
  analysisId: string;
}): Promise<DocumentAnalysis> {
  const prepared = await verifyAndReadUpload(params);
  const expectedId = makeAnalysisId(
    params.uid,
    prepared.contentHash,
    prepared.verified.fileKey
  );

  if (expectedId !== params.analysisId) {
    throw new PrintingError(
      "ANALYSIS_MISMATCH",
      "The document has changed since it was analyzed. Please re-upload the file."
    );
  }

  return analyzeVerifiedUpload(params, prepared);
}

export type CalculatePrintParams = PrintPricingOptions &
  AnalyzeUploadParams & {
    selection: PrintingSelection;
  };

export async function calculatePrint(params: CalculatePrintParams): Promise<PrintEstimate> {
  const analysis = await loadAnalysisForCalculation({
    uid: params.uid,
    fileKey: params.fileKey,
    fileName: params.fileName,
    fileType: params.fileType,
    fileSize: params.fileSize,
    analysisId: params.selection.analysisId,
  });
  const config = await getShopPricingConfig(params.shopId);
  const paperPrice = resolvePaperPrice(config, {
    paperSize: params.selection.paperSize,
    colorMode: colorModeFromString(params.color),
  });

  if (analysis.pageCount < 1) {
    throw new PrintingError("EMPTY_DOCUMENT", "The document has no printable pages.");
  }

  const calculation = calculatePaperSheets({
    totalPages: analysis.pageCount,
    pagesPerSide: params.selection.pagesPerSide,
    sides: params.selection.sides,
    copies: params.selection.copies,
    wastagePercent: params.selection.wastagePercent,
    pricePerSheet: paperPrice.pricePerSheet,
  });

  const services = buildServiceLines({
    config,
    copies: params.selection.copies,
    binding: params.binding,
    finishing: params.finishing,
  });

  return {
    analysis: toAnalysisSummary(analysis),
    selection: params.selection,
    calculation,
    pricing: {
      priceId: paperPrice.priceId,
      version: paperPrice.version,
      name: paperPrice.name,
      pricePerSheet: paperPrice.pricePerSheet,
      currency: "INR",
    },
    services,
    totalCost: roundMoney(calculation.totalPaperCost + servicesTotal(services)),
  };
}

export type DocumentPrintingSnapshot = {
  analysisId: string;
  totalPages: number;
  pages: DocumentAnalysis["pages"];
  detectedPaperSizes: DocumentAnalysis["detectedPaperSizes"];
  hasMixedSizes: boolean;
  source: DocumentAnalysis["source"];
  renderer: string;
  selection: PrintingSelection;
  calculation: PaperCalculation;
  pricing: PrintEstimate["pricing"];
  services: ServiceLine[];
  totalCost: number;
};

/**
 * Server-authoritative calculation used when creating orders. Ensures the
 * analysis belongs to the caller, matches the uploaded document, and prices come
 * from the selected shop's pricingAndServices configuration.
 */
export async function calculateDocumentPrinting(params: {
  uid: string;
  fileKey: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  selection: PrintingSelection;
} & PrintPricingOptions): Promise<DocumentPrintingSnapshot> {
  const analysis = await loadAnalysisForCalculation({
    uid: params.uid,
    fileKey: params.fileKey,
    fileName: params.fileName,
    fileType: params.fileType,
    fileSize: params.fileSize,
    analysisId: params.selection.analysisId,
  });

  if (analysis.fileKey !== params.fileKey) {
    throw new PrintingError(
      "ANALYSIS_MISMATCH",
      "The document analysis does not match the uploaded file."
    );
  }

  const config = await getShopPricingConfig(params.shopId);
  const paperPrice = resolvePaperPrice(config, {
    paperSize: params.selection.paperSize,
    colorMode: colorModeFromString(params.color),
  });

  const calculation = calculatePaperSheets({
    totalPages: analysis.pageCount,
    pagesPerSide: params.selection.pagesPerSide,
    sides: params.selection.sides,
    copies: params.selection.copies,
    wastagePercent: params.selection.wastagePercent,
    pricePerSheet: paperPrice.pricePerSheet,
  });

  const services = buildServiceLines({
    config,
    copies: params.selection.copies,
    binding: params.binding,
    finishing: params.finishing,
  });

  return {
    analysisId: analysis.id,
    totalPages: analysis.pageCount,
    pages: analysis.pages,
    detectedPaperSizes: analysis.detectedPaperSizes,
    hasMixedSizes: analysis.hasMixedSizes,
    source: analysis.source,
    renderer: analysis.renderer,
    selection: params.selection,
    calculation,
    pricing: {
      priceId: paperPrice.priceId,
      version: paperPrice.version,
      name: paperPrice.name,
      pricePerSheet: paperPrice.pricePerSheet,
      currency: "INR",
    },
    services,
    totalCost: roundMoney(calculation.totalPaperCost + servicesTotal(services)),
  };
}

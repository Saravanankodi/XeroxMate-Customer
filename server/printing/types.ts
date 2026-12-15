/**
 * Printing & paper calculation domain types.
 *
 * These types are shared by the rendering/analysis pipeline, the paper
 * calculation engine, the server repositories, and the API layer.
 */

export const PAPER_SIZES = ["A4", "A3", "A5", "Letter", "Legal"] as const;
export type PaperSize = (typeof PAPER_SIZES)[number];

export const DETECTED_PAPER_SIZES = [...PAPER_SIZES, "Custom"] as const;
export type DetectedPaperSize = (typeof DETECTED_PAPER_SIZES)[number];

export const ORIENTATIONS = ["portrait", "landscape"] as const;
export type Orientation = (typeof ORIENTATIONS)[number];

export const PRINT_SIDES = ["single", "double"] as const;
export type PrintSides = (typeof PRINT_SIDES)[number];

export const PAGES_PER_SIDE_OPTIONS = [1, 2, 4, 8] as const;
export type PagesPerSide = (typeof PAGES_PER_SIDE_OPTIONS)[number];

export type PageAnalysis = {
  /** 1-based page number in the canonical rendered PDF. */
  pageNumber: number;
  widthPt: number;
  heightPt: number;
  widthMm: number;
  heightMm: number;
  /** Best-effort original paper size classification for this page. */
  paperSize: DetectedPaperSize;
  orientation: Orientation;
};

/** New analyses emit `pdf` or `image`; the other values are legacy snapshot data. */
export type CanonicalRenderSource = "pdf" | "image" | "text" | "libreoffice";

export type DocumentAnalysis = {
  /** Stable per-user analysis id. */
  id: string;
  uid: string;
  fileKey: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  /** SHA-256 hex of the source bytes; used to derive the deterministic id. */
  contentHash: string;
  pageCount: number;
  pages: PageAnalysis[];
  detectedPaperSizes: DetectedPaperSize[];
  hasMixedSizes: boolean;
  source: CanonicalRenderSource;
  renderer: string;
  createdAt: string;
  schemaVersion: number;
};

export type DocumentAnalysisSummary = {
  id: string;
  pageCount: number;
  pages: PageAnalysis[];
  detectedPaperSizes: DetectedPaperSize[];
  hasMixedSizes: boolean;
  source: CanonicalRenderSource;
  renderer: string;
  createdAt: string;
};

export type PrintingSelection = {
  analysisId: string;
  sides: PrintSides;
  pagesPerSide: PagesPerSide;
  paperSize: PaperSize;
  orientation: Orientation;
  copies: number;
  wastagePercent: number;
};

export type PaperCalculation = {
  totalPages: number;
  pagesPerSide: PagesPerSide;
  printedSidesPerCopy: number;
  sheetsPerCopy: number;
  copies: number;
  totalSheets: number;
  wastagePercent: number;
  wastageSheets: number;
  billableSheets: number;
  pricePerSheet: number;
  currency: "INR";
  totalPaperCost: number;
};

export type ServiceVariant = "binding" | "finishing";

export type ServiceLine = {
  /** Selected service label (e.g. "Spiral binding", "Document lamination"). */
  label: string;
  /** Service category resolved from the shop pricing catalogue. */
  variant: ServiceVariant;
  /** Price id (shop pricingAndServices document id) captured on the estimate. */
  priceId: string;
  /** Pricing version label captured on historical orders. */
  version: string;
  /** Unit price in INR rupees (flat per copy). */
  price: number;
  /** Copies the service applies to. */
  quantity: number;
  /** Total service amount in INR rupees (price × quantity). */
  amount: number;
};

export type PrintEstimate = {
  analysis: DocumentAnalysisSummary;
  selection: PrintingSelection;
  calculation: PaperCalculation;
  pricing: {
    priceId: string;
    version: string;
    name: string;
    pricePerSheet: number;
    currency: "INR";
  };
  /** Binding/finishing line items charged flat per copy. */
  services: ServiceLine[];
  /** Paper cost + services for this document. */
  totalCost: number;
};

export const PRINTING_MAX_PAGES = 1000;

export function toAnalysisSummary(analysis: DocumentAnalysis): DocumentAnalysisSummary {
  return {
    id: analysis.id,
    pageCount: analysis.pageCount,
    pages: analysis.pages,
    detectedPaperSizes: analysis.detectedPaperSizes,
    hasMixedSizes: analysis.hasMixedSizes,
    source: analysis.source,
    renderer: analysis.renderer,
    createdAt: analysis.createdAt,
  };
}

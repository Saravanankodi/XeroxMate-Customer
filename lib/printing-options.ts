import type {
  Orientation,
  PagesPerSide,
  PaperSize,
  PrintSides,
  PrintingSelection,
} from "@/server/printing/types";
import type { PrintSettings, UploadedDocumentDraft } from "@/lib/order-draft";

export const PAPER_OPTIONS = [
  "A4 Paper",
  "A3 Paper",
  "A5 Paper",
  "Letter Paper",
  "Legal Paper",
] as const;

export const LAYOUT_OPTIONS = [
  "1 Page / Sheet",
  "2 Pages / Sheet",
  "4 Pages / Sheet",
  "8 Pages / Sheet",
] as const;

export function paperSizeFromSettings(paper: string): PaperSize {
  const normalized = paper.trim().toLowerCase();
  if (normalized.startsWith("a3")) return "A3";
  if (normalized.startsWith("a5")) return "A5";
  if (normalized.startsWith("letter")) return "Letter";
  if (normalized.startsWith("legal")) return "Legal";
  return "A4";
}

export function pagesPerSideFromSettings(layout: string): PagesPerSide {
  const match = layout.match(/(\d+)/);
  const value = match ? Number.parseInt(match[1], 10) : 1;
  if (value === 8) return 8;
  if (value === 4) return 4;
  if (value === 2) return 2;
  return 1;
}

export function sidesFromSettings(sides: string): PrintSides {
  const normalized = sides.trim().toLowerCase();
  return normalized.includes("back") || normalized.includes("double") || normalized.includes("duplex")
    ? "double"
    : "single";
}

export function orientationFromSettings(orientation: string): Orientation {
  return orientation.trim().toLowerCase().startsWith("landscape") ? "landscape" : "portrait";
}

export function buildPrintingSelection(
  document: UploadedDocumentDraft,
  settings: PrintSettings
): PrintingSelection | null {
  if (!document.analysis) return null;
  return {
    analysisId: document.analysis.id,
    sides: sidesFromSettings(settings.sides),
    pagesPerSide: pagesPerSideFromSettings(settings.layout),
    paperSize: paperSizeFromSettings(settings.paper),
    orientation: orientationFromSettings(settings.orientation),
    copies: Math.max(1, Math.min(999, Math.round(settings.quantity))),
    wastagePercent: 0,
  };
}

export function selectionsEqual(
  a: PrintingSelection | null | undefined,
  b: PrintingSelection | null | undefined
): boolean {
  if (!a || !b) return a === b;
  return (
    a.analysisId === b.analysisId &&
    a.sides === b.sides &&
    a.pagesPerSide === b.pagesPerSide &&
    a.paperSize === b.paperSize &&
    a.orientation === b.orientation &&
    a.copies === b.copies &&
    a.wastagePercent === b.wastagePercent
  );
}

export function formatPaperSize(size: string): string {
  return size === "Custom" ? "custom size" : size;
}

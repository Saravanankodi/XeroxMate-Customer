import { PrintingError } from "@/server/printing/errors";
import {
  PAGES_PER_SIDE_OPTIONS,
  PRINT_SIDES,
  type PagesPerSide,
  type PaperCalculation,
  type PrintSides,
} from "@/server/printing/types";

export const MAX_COPIES = clampInt(process.env.PRINTING_MAX_COPIES, 100, 1, 10_000);
export const MAX_WASTAGE_PERCENT = 25;

function clampInt(raw: string | undefined, fallback: number, min: number, max: number) {
  const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export function roundMoney(amount: number): number {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

export type PaperCalculatorInput = {
  totalPages: number;
  pagesPerSide: PagesPerSide;
  sides: PrintSides;
  copies: number;
  pricePerSheet: number;
  wastagePercent?: number;
};

function assertIntegerInRange(
  value: number,
  min: number,
  max: number,
  field: string
) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new PrintingError(
      "INVALID_PRINTING_OPTIONS",
      `${field} must be an integer between ${min} and ${max}.`
    );
  }
}

/**
 * Pure paper sheet calculation engine. No I/O, no pricing lookups.
 *
 * Formulas:
 *   printedSidesPerCopy = ceil(totalPages / pagesPerSide)
 *   sheetsPerCopy       = single ? printedSidesPerCopy : ceil(printedSidesPerCopy / 2)
 *   totalSheets         = sheetsPerCopy * copies
 *   wastageSheets       = ceil(totalSheets * wastagePercent / 100)   (0 when percent = 0)
 *   billableSheets      = totalSheets + wastageSheets
 *   totalPaperCost      = billableSheets * pricePerSheet
 */
export function calculatePaperSheets(input: PaperCalculatorInput): PaperCalculation {
  const { totalPages, pagesPerSide, sides, copies, pricePerSheet } = input;
  const wastagePercent = input.wastagePercent ?? 0;

  if (!Number.isInteger(totalPages) || totalPages < 1) {
    throw new PrintingError(
      "INVALID_PRINTING_OPTIONS",
      "totalPages must be a positive integer."
    );
  }
  if (!(PAGES_PER_SIDE_OPTIONS as readonly number[]).includes(pagesPerSide)) {
    throw new PrintingError(
      "INVALID_PRINTING_OPTIONS",
      `pagesPerSide must be one of ${PAGES_PER_SIDE_OPTIONS.join(", ")}.`
    );
  }
  if (!(PRINT_SIDES as readonly string[]).includes(sides)) {
    throw new PrintingError("INVALID_PRINTING_OPTIONS", "sides must be single or double.");
  }
  assertIntegerInRange(copies, 1, MAX_COPIES, "copies");
  if (!Number.isFinite(pricePerSheet) || pricePerSheet < 0) {
    throw new PrintingError(
      "INVALID_PRINTING_OPTIONS",
      "pricePerSheet must be a non-negative number."
    );
  }
  if (
    !Number.isFinite(wastagePercent) ||
    wastagePercent < 0 ||
    wastagePercent > MAX_WASTAGE_PERCENT
  ) {
    throw new PrintingError(
      "INVALID_PRINTING_OPTIONS",
      `wastagePercent must be between 0 and ${MAX_WASTAGE_PERCENT}.`
    );
  }

  const printedSidesPerCopy = Math.ceil(totalPages / pagesPerSide);
  const sheetsPerCopy = sides === "double" ? Math.ceil(printedSidesPerCopy / 2) : printedSidesPerCopy;
  const totalSheets = sheetsPerCopy * copies;
  const wastageSheets =
    wastagePercent > 0 ? Math.ceil((totalSheets * wastagePercent) / 100) : 0;
  const billableSheets = totalSheets + wastageSheets;
  const totalPaperCost = roundMoney(billableSheets * pricePerSheet);

  return {
    totalPages,
    pagesPerSide,
    printedSidesPerCopy,
    sheetsPerCopy,
    copies,
    totalSheets,
    wastagePercent,
    wastageSheets,
    billableSheets,
    pricePerSheet,
    currency: "INR",
    totalPaperCost,
  };
}

import { z } from "zod";

import {
  ORIENTATIONS,
  PAGES_PER_SIDE_OPTIONS,
  PAPER_SIZES,
  PRINT_SIDES,
} from "@/server/printing/types";

const MAX_COPIES = 999;
const MAX_WASTAGE_PERCENT = 25;

export const pagesPerSideSchema = z.union(
  PAGES_PER_SIDE_OPTIONS.map((value) => z.literal(value)) as [
    z.ZodLiteral<1>,
    z.ZodLiteral<2>,
    z.ZodLiteral<4>,
    z.ZodLiteral<8>,
  ]
);

export const printingSelectionSchema = z.object({
  analysisId: z.string().trim().min(1).max(256),
  sides: z.enum(PRINT_SIDES),
  pagesPerSide: pagesPerSideSchema,
  paperSize: z.enum(PAPER_SIZES),
  orientation: z.enum(ORIENTATIONS),
  copies: z.number().int().min(1).max(MAX_COPIES),
  wastagePercent: z.number().min(0).max(MAX_WASTAGE_PERCENT).default(0),
});

export type PrintingSelectionInput = z.infer<typeof printingSelectionSchema>;

export const calculatePrintRequestSchema = z.object({
  shopId: z.string().trim().min(1).max(128),
  selection: printingSelectionSchema,
  /** Colour label from print settings (e.g. "Black & White" / "Colour"). */
  color: z.string().trim().max(80).default("Black & White"),
  /** Selected binding label (e.g. "Spiral binding"). */
  binding: z.string().trim().max(80).default("No binding"),
  /** Selected finishing label (e.g. "Document lamination"). */
  finishing: z.string().trim().max(80).default("No extra service"),
  /**
   * Uploaded file metadata so the analysis can be regenerated if its cache entry
   * has expired. Fully validated again when the file is actually re-analyzed.
   */
  fileKey: z.string().trim().min(1).max(1024),
  fileName: z.string().trim().min(1).max(255),
  fileType: z.string().trim().min(1).max(200),
  fileSize: z.number().int().positive(),
});

export type CalculatePrintRequest = z.infer<typeof calculatePrintRequestSchema>;

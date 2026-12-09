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

export const calculatePrintRequestSchema = printingSelectionSchema;

export type CalculatePrintRequest = z.infer<typeof calculatePrintRequestSchema>;

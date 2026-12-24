import {
  type DetectedPaperSize,
  type Orientation,
  type PaperSize,
  PAPER_SIZES,
} from "@/server/printing/types";

const POINTS_PER_INCH = 72;
const MM_PER_INCH = 25.4;

function mmToPt(mm: number): number {
  return (mm / MM_PER_INCH) * POINTS_PER_INCH;
}

function inToPt(inches: number): number {
  return inches * POINTS_PER_INCH;
}

export function ptToMm(points: number): number {
  return (points / POINTS_PER_INCH) * MM_PER_INCH;
}

/** Portrait dimensions for each supported paper size, in PostScript points. */
export const PAPER_DIMENSIONS_PT: Record<PaperSize, { widthPt: number; heightPt: number }> = {
  A4: { widthPt: mmToPt(210), heightPt: mmToPt(297) },
  A3: { widthPt: mmToPt(297), heightPt: mmToPt(420) },
  A5: { widthPt: mmToPt(148), heightPt: mmToPt(210) },
  Letter: { widthPt: inToPt(8.5), heightPt: inToPt(11) },
  Legal: { widthPt: inToPt(8.5), heightPt: inToPt(14) },
};

export function isPaperSize(value: string): value is PaperSize {
  return (PAPER_SIZES as readonly string[]).includes(value);
}

export function getOrientation(widthPt: number, heightPt: number): Orientation {
  return widthPt > heightPt ? "landscape" : "portrait";
}

export function getPaperDimensionsPt(
  size: PaperSize,
  orientation: Orientation = "portrait"
): { widthPt: number; heightPt: number } {
  const dims = PAPER_DIMENSIONS_PT[size];
  return orientation === "landscape"
    ? { widthPt: dims.heightPt, heightPt: dims.widthPt }
    : { widthPt: dims.widthPt, heightPt: dims.heightPt };
}

/**
 * Classify a page size against the supported paper catalogue. Comparison uses a
 * small tolerance so real-world PDFs (which often round dimensions) still match.
 * Returns "Custom" when nothing is close enough.
 */
export function detectPaperSize(widthPt: number, heightPt: number): DetectedPaperSize {
  const shortSide = Math.min(widthPt, heightPt);
  const longSide = Math.max(widthPt, heightPt);

  let best: { size: DetectedPaperSize; delta: number } | null = null;

  for (const size of PAPER_SIZES) {
    const dims = PAPER_DIMENSIONS_PT[size];
    const portraitShort = Math.min(dims.widthPt, dims.heightPt);
    const portraitLong = Math.max(dims.widthPt, dims.heightPt);

    const tolerance = (value: number) => Math.max(2, value * 0.01);
    const shortDelta = Math.abs(shortSide - portraitShort);
    const longDelta = Math.abs(longSide - portraitLong);

    if (shortDelta <= tolerance(portraitShort) && longDelta <= tolerance(portraitLong)) {
      const delta = shortDelta + longDelta;
      if (!best || delta < best.delta) {
        best = { size, delta };
      }
    }
  }

  return best?.size ?? "Custom";
}

export type FitResult = {
  /** Scale factor to apply to the source content. */
  scale: number;
  /** Offset from the target's left edge, in points. */
  xPt: number;
  /** Offset from the target's bottom edge, in points. */
  yPt: number;
  widthPt: number;
  heightPt: number;
};

/**
 * Contain-fit a source rectangle inside a target rectangle, preserving aspect
 * ratio and centering it (no cropping).
 */
export function fitWithin(
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number
): FitResult {
  if (sourceWidth <= 0 || sourceHeight <= 0) {
    return { scale: 1, xPt: 0, yPt: 0, widthPt: 0, heightPt: 0 };
  }

  const scale = Math.min(targetWidth / sourceWidth, targetHeight / sourceHeight);
  const widthPt = sourceWidth * scale;
  const heightPt = sourceHeight * scale;

  return {
    scale,
    xPt: (targetWidth - widthPt) / 2,
    yPt: (targetHeight - heightPt) / 2,
    widthPt,
    heightPt,
  };
}

export function paperLabel(size: DetectedPaperSize): string {
  return size === "Custom" ? "Custom size" : size;
}

import { describe, expect, it } from "vitest";

import {
  PAPER_DIMENSIONS_PT,
  detectPaperSize,
  fitWithin,
  getOrientation,
  getPaperDimensionsPt,
  paperLabel,
  ptToMm,
} from "@/server/printing/paper-size";

describe("paper-size", () => {
  it("exposes portrait dimensions for every paper size", () => {
    expect(PAPER_DIMENSIONS_PT.A4.widthPt).toBeCloseTo(595.28, 1);
    expect(PAPER_DIMENSIONS_PT.A4.heightPt).toBeCloseTo(841.89, 1);
    expect(PAPER_DIMENSIONS_PT.Letter.widthPt).toBeCloseTo(612, 2);
    expect(PAPER_DIMENSIONS_PT.Letter.heightPt).toBeCloseTo(792, 2);
  });

  it("detects standard portrait and landscape sizes", () => {
    expect(detectPaperSize(595.28, 841.89)).toBe("A4");
    expect(detectPaperSize(841.89, 595.28)).toBe("A4");
    expect(detectPaperSize(612, 792)).toBe("Letter");
    expect(detectPaperSize(612, 1008)).toBe("Legal");
    expect(detectPaperSize(419.53, 595.28)).toBe("A5");
  });

  it("tolerates small rounding differences", () => {
    expect(detectPaperSize(595, 842)).toBe("A4");
  });

  it("returns Custom for unknown sizes", () => {
    expect(detectPaperSize(300, 300)).toBe("Custom");
    expect(paperLabel("Custom")).toBe("Custom size");
  });

  it("computes orientation and dimensions", () => {
    expect(getOrientation(595, 842)).toBe("portrait");
    expect(getOrientation(842, 595)).toBe("landscape");
    expect(getPaperDimensionsPt("A4", "landscape")).toEqual({
      widthPt: PAPER_DIMENSIONS_PT.A4.heightPt,
      heightPt: PAPER_DIMENSIONS_PT.A4.widthPt,
    });
  });

  it("converts points to millimetres", () => {
    expect(ptToMm(72)).toBeCloseTo(25.4, 5);
  });

  it("fits content inside a target while centering it", () => {
    const fit = fitWithin(100, 200, 400, 400);
    expect(fit.scale).toBeCloseTo(2, 5);
    expect(fit.widthPt).toBeCloseTo(200, 5);
    expect(fit.heightPt).toBeCloseTo(400, 5);
    expect(fit.xPt).toBeCloseTo(100, 5);
    expect(fit.yPt).toBeCloseTo(0, 5);
  });
});

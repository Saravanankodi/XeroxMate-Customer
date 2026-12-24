import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";

import { PrintingError } from "@/server/printing/errors";
import { analyzePdf } from "@/server/printing/pdf-analyzer";

describe("pdf-analyzer", () => {
  it("counts pages and detects paper sizes", async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage([595.28, 841.89]);
    pdf.addPage([595.28, 841.89]);
    pdf.addPage([612, 792]);
    const bytes = await pdf.save();

    const result = await analyzePdf(bytes);

    expect(result.pageCount).toBe(3);
    expect(result.pages).toHaveLength(3);
    expect(result.pages[0].paperSize).toBe("A4");
    expect(result.pages[0].orientation).toBe("portrait");
    expect(result.pages[2].paperSize).toBe("Letter");
    expect(result.hasMixedSizes).toBe(true);
    expect(result.detectedPaperSizes.sort()).toEqual(["A4", "Letter"]);
  });

  it("detects landscape orientation", async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage([841.89, 595.28]);
    const result = await analyzePdf(await pdf.save());

    expect(result.pages[0].orientation).toBe("landscape");
    expect(result.pages[0].paperSize).toBe("A4");
  });

  it("rejects corrupt input", async () => {
    await expect(analyzePdf(new Uint8Array([1, 2, 3, 4]))).rejects.toBeInstanceOf(PrintingError);
  });

  it("enforces the configured page limit", async () => {
    const previous = process.env.PRINTING_MAX_PAGES;
    process.env.PRINTING_MAX_PAGES = "1";
    try {
      const pdf = await PDFDocument.create();
      pdf.addPage([595.28, 841.89]);
      pdf.addPage([595.28, 841.89]);
      const bytes = await pdf.save();

      await expect(analyzePdf(bytes)).rejects.toMatchObject({ code: "EXCESSIVE_PAGE_COUNT" });
    } finally {
      if (previous === undefined) delete process.env.PRINTING_MAX_PAGES;
      else process.env.PRINTING_MAX_PAGES = previous;
    }
  });
});

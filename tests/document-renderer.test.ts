import sharp from "sharp";
import { describe, expect, it } from "vitest";

import {
  assertValidFileSignature,
  renderToCanonicalPdf,
} from "@/server/printing/document-renderer";
import { PrintingError } from "@/server/printing/errors";
import { analyzePdf } from "@/server/printing/pdf-analyzer";

describe("document-renderer", () => {
  it("rejects files whose signature does not match the declared type", () => {
    const fakePdf = new TextEncoder().encode("not a pdf");
    expect(() =>
      assertValidFileSignature("application/pdf", fakePdf)
    ).toThrow(PrintingError);
  });

  it("accepts a real PDF signature", () => {
    const header = new TextEncoder().encode("%PDF-1.7\n");
    expect(() => assertValidFileSignature("application/pdf", header)).not.toThrow();
  });

  it("paginates plain text into a printable PDF", async () => {
    const lines = Array.from({ length: 200 }, (_, index) => `Line ${index + 1}`);
    const bytes = new TextEncoder().encode(lines.join("\n"));

    const rendered = await renderToCanonicalPdf({
      fileType: "text/plain",
      fileName: "notes.txt",
      bytes,
    });

    expect(rendered.source).toBe("text");
    const analysis = await analyzePdf(rendered.pdfBytes);
    expect(analysis.pageCount).toBeGreaterThan(1);
  });

  it("renders an image to a single page PDF preserving aspect ratio", async () => {
    const png = await sharp({
      create: {
        width: 400,
        height: 200,
        channels: 3,
        background: { r: 255, g: 255, b: 255 },
      },
    })
      .png()
      .toBuffer();

    const rendered = await renderToCanonicalPdf({
      fileType: "image/png",
      fileName: "photo.png",
      bytes: new Uint8Array(png),
    });

    const analysis = await analyzePdf(rendered.pdfBytes);
    expect(analysis.pageCount).toBe(1);
    const page = analysis.pages[0];
    expect(page.widthPt / page.heightPt).toBeCloseTo(2, 1);
  });

  it("rejects empty text documents", async () => {
    await expect(
      renderToCanonicalPdf({
        fileType: "text/plain",
        fileName: "empty.txt",
        bytes: new TextEncoder().encode("   \n  "),
      })
    ).rejects.toMatchObject({ code: "EMPTY_DOCUMENT" });
  });

  it("rejects unsupported MIME types", async () => {
    await expect(
      renderToCanonicalPdf({
        fileType: "application/zip" as never,
        fileName: "archive.zip",
        bytes: new Uint8Array([1, 2, 3]),
      })
    ).rejects.toMatchObject({ code: "UNSUPPORTED_DOCUMENT_TYPE" });
  });
});

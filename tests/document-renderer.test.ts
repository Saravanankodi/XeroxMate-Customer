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

  it("rejects Office and text MIME types", async () => {
    await expect(
      renderToCanonicalPdf({
        fileType: "text/plain" as never,
        fileName: "notes.txt",
        bytes: new TextEncoder().encode("hello"),
      })
    ).rejects.toMatchObject({ code: "UNSUPPORTED_DOCUMENT_TYPE" });

    await expect(
      renderToCanonicalPdf({
        fileType:
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document" as never,
        fileName: "sample.docx",
        bytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04]),
      })
    ).rejects.toMatchObject({ code: "UNSUPPORTED_DOCUMENT_TYPE" });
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

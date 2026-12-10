import { PDFDocument } from "pdf-lib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderToCanonicalPdf } from "@/server/printing/document-renderer";
import { PrintingError } from "@/server/printing/errors";

const DOCX_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document" as const;

const OFFICE_BYTES = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4]);

async function makePdf(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.addPage([595, 842]);
  return pdf.save();
}

type FetchArgs = [url: string | URL | Request, init?: RequestInit];

function okFetch(pdf: Uint8Array) {
  return vi.fn<(...args: FetchArgs) => Promise<Response>>(
    async () => new Response(Buffer.from(pdf), { status: 200 })
  );
}

describe("document-renderer remote Office conversion", () => {
  const originalUrl = process.env.OFFICE_CONVERTER_URL;
  const originalToken = process.env.OFFICE_CONVERTER_TOKEN;

  beforeEach(() => {
    process.env.OFFICE_CONVERTER_URL = "http://converter.test/";
    delete process.env.OFFICE_CONVERTER_TOKEN;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (originalUrl === undefined) delete process.env.OFFICE_CONVERTER_URL;
    else process.env.OFFICE_CONVERTER_URL = originalUrl;
    if (originalToken === undefined) delete process.env.OFFICE_CONVERTER_TOKEN;
    else process.env.OFFICE_CONVERTER_TOKEN = originalToken;
  });

  it("POSTs the document to the converter and returns its PDF", async () => {
    const pdf = await makePdf();
    const fetchMock = okFetch(pdf);
    vi.stubGlobal("fetch", fetchMock);

    const rendered = await renderToCanonicalPdf({
      fileType: DOCX_TYPE,
      fileName: "sample.docx",
      bytes: OFFICE_BYTES,
    });

    expect(rendered.source).toBe("libreoffice");
    expect(rendered.renderer).toBe("office-converter");
    expect(rendered.pdfBytes.subarray(0, 5)).toEqual(
      new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("http://converter.test/convert");
    expect(init?.method).toBe("POST");
    const headers = init?.headers as Record<string, string>;
    expect(headers["X-File-Name"]).toBe("sample.docx");
    expect(headers["X-File-Type"]).toBe(DOCX_TYPE);
    expect(headers.Authorization).toBeUndefined();
  });

  it("sends a bearer token when configured", async () => {
    process.env.OFFICE_CONVERTER_TOKEN = "secret-token";
    const pdf = await makePdf();
    const fetchMock = okFetch(pdf);
    vi.stubGlobal("fetch", fetchMock);

    await renderToCanonicalPdf({
      fileType: DOCX_TYPE,
      fileName: "sample.docx",
      bytes: OFFICE_BYTES,
    });

    const [, init] = fetchMock.mock.calls[0]!;
    const headers = init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer secret-token");
  });

  it("throws LIBREOFFICE_UNAVAILABLE when no converter is configured", async () => {
    delete process.env.OFFICE_CONVERTER_URL;

    await expect(
      renderToCanonicalPdf({
        fileType: DOCX_TYPE,
        fileName: "sample.docx",
        bytes: OFFICE_BYTES,
      })
    ).rejects.toMatchObject({ code: "LIBREOFFICE_UNAVAILABLE" });
  });

  it("maps converter failures to CONVERSION_FAILED", async () => {
    const fetchMock = vi.fn(
      async () => new Response("LibreOffice exploded", { status: 500 })
    );
    vi.stubGlobal("fetch", fetchMock);

    const error = await renderToCanonicalPdf({
      fileType: DOCX_TYPE,
      fileName: "sample.docx",
      bytes: OFFICE_BYTES,
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(PrintingError);
    expect((error as PrintingError).code).toBe("CONVERSION_FAILED");
  });
});

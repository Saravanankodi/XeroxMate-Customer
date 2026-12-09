import { existsSync } from "node:fs";

import { zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { renderToCanonicalPdf } from "@/server/printing/document-renderer";
import { analyzePdf } from "@/server/printing/pdf-analyzer";

const WINDOWS_DEFAULT = "C:\\Program Files\\LibreOffice\\program\\soffice.exe";

function resolveLibreOffice(): string | null {
  const configured = process.env.LIBREOFFICE_BIN?.trim();
  if (configured) return configured;
  if (process.platform === "win32" && existsSync(WINDOWS_DEFAULT)) return WINDOWS_DEFAULT;
  return null;
}

const libreOffice = resolveLibreOffice();

function minimalDocx(): Uint8Array {
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": new TextEncoder().encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`
    ),
    "_rels/.rels": new TextEncoder().encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`
    ),
    "word/document.xml": new TextEncoder().encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Hello XeroxMate</w:t></w:r></w:p></w:body></w:document>`
    ),
  };
  return zipSync(files);
}

describe.skipIf(!libreOffice)("document-renderer (LibreOffice)", () => {
  it("converts a DOCX to a printable PDF", async () => {
    process.env.LIBREOFFICE_BIN = libreOffice ?? undefined;
    const rendered = await renderToCanonicalPdf({
      fileType:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      fileName: "sample.docx",
      bytes: minimalDocx(),
    });

    expect(rendered.source).toBe("libreoffice");
    const analysis = await analyzePdf(rendered.pdfBytes);
    expect(analysis.pageCount).toBeGreaterThanOrEqual(1);
  }, 60_000);
});

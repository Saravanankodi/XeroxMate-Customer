"use client";

import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  Download,
  Eye,
  FileImage,
  Printer,
} from "lucide-react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { IconTile } from "@/components/ui/IconTile";
import type { OrderDocumentDetail } from "@/types/order-details";

interface DocumentPreviewProps {
  orderId: string;
  documents: OrderDocumentDetail[];
}

function formatFileSize(bytes: number) {
  if (!bytes || bytes <= 0) return "—";
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.max(1, Math.round(kb))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function fileKindLabel(fileType: string) {
  const value = fileType.toLowerCase();
  if (value.includes("pdf")) return "PDF";
  if (value.includes("png")) return "PNG";
  if (value.includes("jpeg") || value.includes("jpg")) return "JPG";
  if (value.includes("webp")) return "WEBP";
  if (value.includes("word") || value.includes("doc")) return "DOC";
  return "FILE";
}

export default function DocumentPreview({
  orderId,
  documents,
}: DocumentPreviewProps) {
  const [expandedId, setExpandedId] = useState<string | null>(
    documents[0]?.id ?? null
  );

  if (documents.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#E2E7F4] bg-[#FAF8FF] px-4 py-10 text-center">
        <IconTile icon={FileImage} size="md" />
        <p className="text-sm font-semibold text-[#0F172A]">
          No documents attached
        </p>
        <p className="text-xs text-[#64748B]">
          Documents will appear here once the order has been uploaded.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {documents.map((document, index) => {
        const open = expandedId === document.id;
        const pageCount = document.pageCount ?? 0;
        const specRows = [
          { label: "Paper", value: document.specification.paper },
          { label: "Print type", value: document.specification.printType },
          { label: "Sides", value: document.specification.sides },
          { label: "Orientation", value: document.specification.orientation },
          { label: "Copies", value: String(document.specification.copies) },
          { label: "Page range", value: document.specification.pages },
          { label: "Page layout", value: document.specification.pageLayout },
          { label: "Binding", value: document.specification.binding },
          { label: "Extras", value: document.specification.extras },
          { label: "Delivery", value: document.specification.deliveryOption },
        ];

        return (
          <article
            key={document.id || index}
            className="overflow-hidden rounded-xl border border-[#E2E7F4] bg-[#FAF8FF]"
          >
            <button
              type="button"
              onClick={() => setExpandedId(open ? null : document.id)}
              aria-expanded={open}
              aria-label={`${open ? "Hide" : "Show"} details for ${document.fileName}`}
              className="flex w-full items-center gap-3 p-3 text-left transition hover:bg-[#F2F3FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#005AB6]/30"
            >
              <IconTile icon={FileImage} size="sm" />

              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <Badge tone="info" size="sm">
                    Document {index + 1}
                  </Badge>
                  {open ? (
                    <Badge tone="success" size="sm">
                      Viewing
                    </Badge>
                  ) : null}
                </span>

                <span className="mt-1 block truncate text-sm font-semibold text-[#131B2E]">
                  {document.fileName}
                </span>

                <span className="block text-xs text-[#444651]">
                  {fileKindLabel(document.fileType)} · {pageCount}{" "}
                  {pageCount === 1 ? "Page" : "Pages"} ·{" "}
                  {formatFileSize(document.fileSize)}
                </span>
              </span>

              <ChevronDown
                className={`h-4 w-4 shrink-0 text-[#444651] transition-transform ${
                  open ? "rotate-180" : ""
                }`}
                aria-hidden="true"
              />
            </button>

            {open ? (
              <div className="space-y-4 border-t border-[#DAE2FD] bg-white p-4">
                <div className="grid gap-4 sm:grid-cols-[150px_minmax(0,1fr)]">
                  <div className="relative flex aspect-3/4 w-full flex-col items-center justify-center gap-2 overflow-hidden rounded-lg border border-[#E2E7F4] bg-[#FAF8FF] p-3 text-center">
                    <FileImage size={28} className="text-[#2563EB]" />
                    <p className="line-clamp-2 text-xs font-semibold text-[#131B2E]">
                      {document.fileName}
                    </p>
                    <p className="text-[11px] text-[#64748B]">
                      {pageCount} {pageCount === 1 ? "page" : "pages"}
                    </p>
                  </div>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F1F5F9] pb-2">
                      <span className="text-xs font-bold uppercase tracking-wide text-[#00236F]">
                        Print Specification
                      </span>

                      <Badge tone="success" size="sm">
                        <CheckCircle2 size={12} aria-hidden="true" />
                        Verified
                      </Badge>
                    </div>

                    <dl className="relative mt-2 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
                      <div className="pointer-events-none absolute inset-y-0 left-1/2 hidden w-px -translate-x-1/2 bg-[#CBD5E1] sm:block" aria-hidden="true" />
                      {specRows.map((spec) => (
                        <div
                          key={spec.label}
                          className="flex items-center justify-between gap-3 border-b border-[#F1F5F9] py-1.5 last:border-b-0"
                        >
                          <dt className="text-xs font-medium text-[#444651]">
                            {spec.label}
                          </dt>
                          <dd className="text-right text-xs font-bold text-[#131B2E]">
                            {spec.value}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                </div>

                {/* <div className="flex flex-wrap gap-2 max-sm:justify-center">
                  {document.fileUrl ? (
                    <a
                      href={document.fileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Button variant="outline" size="sm">
                        <Eye size={14} />
                        Preview
                      </Button>
                    </a>
                  ) : (
                    <Button variant="outline" size="sm" disabled>
                      <Eye size={14} />
                      Preview
                    </Button>
                  )}

                  {document.fileUrl ? (
                    <a href={document.fileUrl} download={document.fileName}>
                      <Button variant="outline" size="sm">
                        <Download size={14} />
                        Raw
                      </Button>
                    </a>
                  ) : (
                    <Button variant="outline" size="sm" disabled>
                      <Download size={14} />
                      Raw
                    </Button>
                  )}

                  <Button
                    variant="primary"
                    size="sm"
                    disabled={!document.fileUrl}
                    onClick={() =>
                      document.fileUrl &&
                      window.open(document.fileUrl, "_blank", "noopener")
                    }
                  >
                    <Printer size={14} />
                    Print
                  </Button>
                </div> */}
              </div>
            ) : null}
          </article>
        );
      })}

      <p className="text-[11px] leading-4 text-[#94A3B8]">
        Order reference: {orderId}
      </p>
    </div>
  );
}

import type { PrintSpecification as PrintSpecificationType } from "@/types/order-details";
import { CheckCircle2, ChevronDown, Download, Eye, FileImage, Printer } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/Button";

type SpecRow = { label: string; value: string; hint?: string };

interface Props {
  fileName: string;
  pages: number;
  fileSize: string;
  fileUrl?: string;
  specification: PrintSpecificationType;
}

export default function DocumentInspection({
  fileName,
  pages,
  fileSize,
  fileUrl,
  specification,
}: Props) {
  const [open, setOpen] = useState(true);

  const specs: SpecRow[] = [
    { label: "Paper", value: specification.paper },
    { label: "Print type", value: specification.printType },
    { label: "Sides", value: specification.sides },
    { label: "Orientation", value: specification.orientation },
    { label: "Copies", value: String(specification.copies) },
    { label: "Pages", value: specification.pages },
    { label: "Page layout", value: specification.pageLayout },
    { label: "Binding", value: specification.binding },
    { label: "Extras", value: specification.extras },
    { label: "Delivery option", value: specification.deliveryOption },
  ];

  return (
    <section className="space-y-2">
      <div className="overflow-hidden rounded-xl border border-[#E2E7F4] bg-[#FAF8FF]">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-label={`${open ? "Hide" : "Show"} print specification for ${fileName}`}
          className="flex w-full items-center gap-3 p-3 text-left transition hover:bg-[#F2F3FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#005AB6]/30"
        >
          <span className="flex h-12 w-10 shrink-0 items-center justify-center rounded-lg bg-[#131B2E] text-white">
            <FileImage size={20} />
          </span>

          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-[#E0E3FF] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#3A4379]">
                Document 1
              </span>
              {open ? (
                <span className="rounded bg-[#E7F8EE] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#1E7A45]">
                  Viewing
                </span>
              ) : null}
            </span>

            <span className="mt-1 block truncate text-sm font-semibold text-[#131B2E]">
              {fileName}
            </span>

            <span className="block text-xs text-[#444651]">
              PDF · {pages} {pages === 1 ? "Page" : "Pages"} · {fileSize}
            </span>
          </span>

          <ChevronDown
            className={`h-4 w-4 shrink-0 text-[#444651] transition-transform ${open ? "rotate-180" : ""}`}
            aria-hidden="true"
          />
        </button>

        {open ? (
          <div className="border-t border-[#DAE2FD] bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F1F5F9] px-4 py-2.5">
              <span className="text-xs font-bold uppercase tracking-wide text-[#00236F]">
                Print Specification
              </span>

              <span className="inline-flex items-center gap-1 rounded-full bg-[#F2F3FF] px-2.5 py-1 text-xs font-medium text-[#444651]">
                <CheckCircle2 size={12} className="text-[#005AB6]" />
                Verified Settings
              </span>
            </div>

            <div className="divide-y divide-[#DAE2FD] bg-[#F2F3FF]">
              {specs.map((spec) => {
                const pageMatch =
                  spec.label === "Pages" ? spec.value.match(/^(.*?)(\(.*\))$/) : null;
                const primaryValue = pageMatch ? pageMatch[1].trim() : spec.value;
                const secondaryValue = pageMatch ? pageMatch[2] : null;

                return (
                  <div
                    key={spec.label}
                    className="flex items-center justify-between gap-4 px-4 py-[10px]"
                  >
                    <span className="text-sm font-medium leading-5 text-[#444651]">
                      {spec.label}
                    </span>

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <span className="text-xs font-bold leading-4 text-[#131B2E]">
                        {primaryValue}
                      </span>

                      {secondaryValue ? (
                        <span className="text-xs font-normal leading-5 text-[#757682]">
                          {secondaryValue}
                        </span>
                      ) : null}

                      {spec.hint ? (
                        <span className="rounded bg-[#E0E3FF] px-2 py-0.5 text-xs font-semibold leading-5 text-[#00236F]">
                          {spec.hint}
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2 pt-1 max-sm:justify-center">
        {fileUrl ? (
          <a href={fileUrl} target="_blank" rel="noopener noreferrer">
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

        {fileUrl ? (
          <a href={fileUrl} download={fileName}>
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

        <Button variant="primary" size="sm" disabled={!fileUrl} onClick={() => fileUrl && window.open(fileUrl, "_blank") }>
          <Printer size={14} />
          Print
        </Button>
      </div>
    </section>
  );
}

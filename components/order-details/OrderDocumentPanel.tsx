import { FileImage } from "lucide-react";

import { Badge } from "@/components/ui/Badge";
import { IconTile } from "@/components/ui/IconTile";
import type { OrderDocumentDetail } from "@/types/order-details";

import DocumentPreview from "./DocumentPreview";

interface OrderDocumentPanelProps {
  orderId: string;
  documents: OrderDocumentDetail[];
}

export default function OrderDocumentPanel({
  orderId,
  documents,
}: OrderDocumentPanelProps) {
  const fileLabel = documents.length === 1 ? "Document" : "Documents";

  return (
    <section className="overflow-hidden rounded-xl border border-[#E2E7F4] bg-white shadow-[0px_1px_2px_rgba(0,0,0,0.05)]">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-5 sm:pt-5">
        <div className="flex min-w-0 items-center gap-3">
          <IconTile icon={FileImage} size="sm" />

          <div className="min-w-0">
            <h2 className="font-heading text-base font-semibold leading-6 text-[#0F172A] sm:text-[17px]">
              Document Details &amp; Job Preview
            </h2>

            <p className="mt-0.5 text-xs leading-4 text-[#64748B]">
              {documents.length} {fileLabel.toLowerCase()} queued for production
            </p>
          </div>
        </div>

        <Badge tone="info" size="md">
          {documents.length} {fileLabel}
        </Badge>
      </div>

      <div className="px-4 pb-4 pt-3 sm:px-5 sm:pb-5">
        <DocumentPreview orderId={orderId} documents={documents} />
      </div>
    </section>
  );
}

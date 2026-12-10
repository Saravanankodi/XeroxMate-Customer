
"use client";

import type { PrintShopApi } from "@/types/shop";
import type { UploadedDocumentDraft } from "@/lib/order-draft";
import {
  ArrowRight,
  ArrowLeft,
  FileText,
  LockKeyhole,
  Store,
  BadgeCheck,
} from "lucide-react";



type OrderSummaryProps = {
  shop: PrintShopApi;
  documents: UploadedDocumentDraft[];
  printingCost: number;
  onContinue: () => void;
  onBack: () => void;
};

export default function OrderSummary({
  shop,
  documents,
  printingCost,
  onContinue,
  onBack,
}: OrderSummaryProps) {
  const totalPages = documents.reduce((sum, doc) => sum + (doc.pageCount ?? 0), 0);
  const printCost = printingCost;
  const subsidy = 0;
  const tax = 0;
  const total = Math.max(0, printCost - subsidy + tax);

  return (
    <aside className="sm:rounded-2xl rounded-lg border border-slate-200 bg-white p-3 shadow-sm sm:p-5">
      <div className="sm:mb-4 mb-2 flex items-start justify-between gap-3">
        <div>
          <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
            <BadgeCheck size={13} />
            XeroxMate Certified Partner Hub
          </p>

          <h2 className="mt-1 text-base font-bold leading-tight">
            {shop.name}
          </h2>

          <p className="mt-1 text-xs leading-4 text-slate-500">
            {shop.locality} · {shop.distance} from your GPS pin
          </p>
        </div>

        <div className="rounded-xl bg-indigo-50 p-2.5 text-blue-900">
          <Store size={18} />
        </div>
      </div>

      <div className="rounded-xl bg-indigo-50 p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
            Configured Files
          </span>

          <span className="text-[11px] font-semibold text-blue-700">
            {documents.length} file{documents.length === 1 ? "" : "s"} attached
          </span>
        </div>

        <div className="space-y-2">
          {documents.length === 0 && (
            <p className="text-[11px] text-slate-500">No files selected</p>
          )}

          {documents.map((doc, index) => {
            const quantity = doc.settings?.quantity ?? 1;
            const color = doc.settings?.color === "Colour" ? "Colour" : "Black & White";
            const sides = doc.settings?.sides === "Front and back" ? "Duplex" : "Single";
            const docCost =
              doc.paperPreview && doc.pricedShopId === shop.id
                ? doc.paperPreview.totalCost
                : null;
            return (
              <div key={doc.fileKey} className="flex items-center gap-2.5 rounded-lg bg-white/70 p-2">
                <div className="hidden sm:block shrink-0 rounded-lg bg-blue-950 p-2 text-white">
                  <FileText size={14} />
                </div>

                <div className="min-w-0 flex-1">
                  <p className="break-all text-[11px] font-semibold text-slate-800">
                    {index + 1}. {doc.fileName}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {doc.pageCount ?? 0} pages · {color} · {sides} · {quantity}{" "}
                    {quantity === 1 ? "set" : "sets"}
                  </p>
                </div>

                <p className="shrink-0 text-[11px] font-bold text-blue-900">
                  {docCost === null ? "—" : `₹${docCost.toFixed(2)}`}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      <div className="my-4 space-y-3 text-xs">
        <div className="flex items-center justify-between gap-3">
          <span className="text-secoundry">
            Laser Print Cost ({totalPages} pages)
          </span>
          <b>₹{printCost.toFixed(2)}</b>
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="text-secondary">
            Campus Student Subsidy
          </span>
          <b className="text-emerald-700">
            −₹{subsidy.toFixed(2)} (Waived)
          </b>
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="text-secondary">GST (included)</span>
          <b>₹{tax.toFixed(2)}</b>
        </div>
      </div>

      <div className="rounded-xl flex items-center justify-center bg-indigo-50 p-3.5">
        <div className="w-full flex-1">
          <p className="text-base font-bold">Final Payable</p>
          <p className="mt-1 text-xs font-bold text-secondary">
            Instant UPI / Pay at Counter
          </p>
        </div>
        <p className="mt-1 text-[30px] font-extrabold tracking-tight text-primary">
          ₹{total.toFixed(2)}
        </p>
      </div>

      <div className="mt-3 hidden sm:flex items-start gap-2 rounded-lg bg-indigo-50/70 p-3">
        <LockKeyhole
          size={13}
          className="mt-0.5 shrink-0 text-emerald-700"
        />
        <p className="text-[11px] leading-4 text-slate-600">
          Zero-Leak Guard: documents should be handled securely and
          removed from temporary storage according to your retention policy.
        </p>
      </div>

      <button
        type="button"
        onClick={onContinue}
        className="mt-4 flex h-10 w-full text-base items-center justify-center gap-2 rounded-lg bg-linear-to-r from-blue-900 to-blue-600 px-3 font-semibold text-white shadow-sm transition hover:brightness-110"
      >
        Confirm Shop & Proceed
        <ArrowRight size={24} />
      </button>

      <button
        type="button"
        onClick={onBack}
        className="mt-2 flex h-9 w-full items-center justify-center gap-1 rounded-lg bg-indigo-50 px-3 text-base font-semibold text-slate-600 transition hover:bg-indigo-100"
      >
        <ArrowLeft size={24} />
        Back to Specifications
      </button>
    </aside>
  );
}

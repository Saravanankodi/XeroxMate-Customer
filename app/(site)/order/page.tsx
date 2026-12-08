"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  Minus,
  Plus,
} from "lucide-react";

import OrderStepper from "@/components/layout/OrderStepper";
import DocumentUploadPanel from "@/components/order/DocumentUploadPanel";
import {
  type PrintSettings,
  type UploadedDocumentDraft,
  useOrderDraft,
} from "@/lib/order-draft";

const initialSettings: PrintSettings = {
  paper: "A4 Paper",
  color: "Black & White",
  sides: "Front only",
  binding: "No binding",
  layout: "1 Page / Sheet",
  finishing: "No extra service",
  orientation: "Portrait",
  quantity: 1,
  pageRange: "All",
  instructions: "",
};

type SelectFieldProps = {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
};

function SelectField({ label, value, options, onChange }: SelectFieldProps) {
  return (
    <label className="block min-w-0">
      <span className="mb-1.5 block text-xs sm:text-sm font-bold uppercase tracking-wide text-slate-500">
        {label}
      </span>
      <span className="relative block">
        <select
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="h-8 sm:h-11 w-full appearance-none rounded-md border border-slate-300 bg-white px-2 pr-5 text-xs text-slate-700 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100 sm:px-3 sm:pr-9 sm:text-sm"
        >
          {options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
        <ChevronDown
          size={15}
          className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-500"
        />
      </span>
    </label>
  );
}

function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function SpecificationsPage() {
  const router = useRouter();
  const { draft, updateDraft } = useOrderDraft();
  const [error, setError] = useState("");
  const settings = draft.settings ?? initialSettings;
  const documents = draft.documents;
  const totalSize = documents.reduce((sum, doc) => sum + doc.fileSize, 0);

  function updateSetting<K extends keyof PrintSettings>(key: K, value: PrintSettings[K]) {
    updateDraft({ settings: { ...settings, [key]: value } });
  }

  function handleDocumentsChange(next: UploadedDocumentDraft[]) {
    setError("");
    updateDraft({
      documents: next,
      pageCount: next.reduce((sum, doc) => sum + (doc.pageCount ?? 0), 0),
    });
  }

  function continueToStore() {
    if (documents.length === 0) {
      setError("Please upload and verify at least one document before continuing.");
      return;
    }
    setError("");
    updateDraft({ settings });
    router.push("/order/store");
  }

  return (
    <div className="flex flex-1 flex-col bg-[#f8f8fd] text-slate-800">
      <main className="mx-auto w-full max-w-screen flex-1 px-4 py-5 sm:px-6 lg:px-8">
        <section className="mb-4 flex-col justify-between gap-4 sm:mb-6 sm:flex sm:border-b sm:border-slate-200 sm:bg-white sm:px-5 sm:py-3 md:flex-row md:items-center">
          <div className="mb-2 sm:mb-0">
            <h1 className="text-2xl font-bold sm:tracking-tight">
              <span className="hidden sm:block">Configure</span> Document Customization
            </h1>
            <p className="mt-1 hidden text-sm text-slate-500 sm:block">
              Fine-tune print paper stock, binding, duplex options, and volume specifications.
            </p>
          </div>
          <OrderStepper currentStep={2} />
        </section>

        <div className="grid items-start sm:gap-6 lg:grid-cols-[0.82fr_1.18fr]">
          <section className="space-y-5">
            <DocumentUploadPanel documents={documents} onDocumentsChange={handleDocumentsChange} />

            <div className="hidden sm:block">
              <p className="text-sm font-semibold uppercase tracking-wide text-slate-400">
                Loaded in Session
              </p>
              <div className="mt-3 space-y-2">
                {documents.length === 0 ? (
                  <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
                    <div className="shrink-0 rounded-lg bg-rose-50 p-2.5 text-rose-500">
                      <FileText size={18} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-800">No document selected</p>
                      <p className="mt-1 text-xs text-slate-400">Upload a file to start configuring</p>
                    </div>
                  </div>
                ) : (
                  documents.map((doc) => (
                    <div key={doc.fileKey} className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
                      <div className="shrink-0 rounded-lg bg-rose-50 p-2.5 text-rose-500">
                        <FileText size={18} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-slate-800">{doc.fileName}</p>
                        <p className="mt-1 text-xs text-slate-400">
                          {formatSize(doc.fileSize)} • Verified and ready to configure
                        </p>
                      </div>
                      <CheckCircle2 size={20} className="shrink-0 text-emerald-500" />
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="mb-5 flex items-center justify-between gap-3 border-b border-slate-100 pb-1">
              <div className="min-w-0">
                <p className="max-w-50 truncate text-xs font-medium text-slate-700 sm:text-sm">
                  Applied to: {documents.length > 0 ? `${documents.length} document(s)` : "Select a document"}
                </p>
                <span className="mt-1 flex items-center gap-2 text-[9px] text-slate-400 sm:text-xs">
                  {documents.length} file(s)
                  <div className="h-1.5 w-1.5 rounded-full bg-[#CBD5E1]" />
                  {formatSize(totalSize)}
                  <div className="h-1.5 w-1.5 rounded-full bg-[#CBD5E1]" />
                  <span className="w-fit rounded-sm bg-[#E0F2FEB2] px-2 py-1 text-[9px] text-primary sm:text-xs">
                    Verified upload
                  </span>
                </span>
              </div>
              <span className="shrink-0 rounded bg-sky-50 px-2 py-1 text-[11px] font-semibold text-sky-700">
                {documents.length > 0 ? "FILES READY" : "NO FILE"}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-2">
              <SelectField label="Paper Type" value={settings.paper} onChange={(value) => updateSetting("paper", value)} options={["A4 Paper", "A3 Paper", "A5 Paper"]} />
              <div>
                <span className="mb-1.5 block text-xs sm:text-sm font-bold uppercase tracking-wide text-slate-500">Quantity (Sets)</span>
                <div className="flex h-8 items-center overflow-hidden rounded-md border border-slate-300 sm:h-11">
                  <button type="button" aria-label="Decrease quantity" disabled={settings.quantity <= 1} onClick={() => updateSetting("quantity", Math.max(1, settings.quantity - 1))} className="flex h-full items-center border-r border-slate-200 px-3 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40">
                    <Minus size={12} />
                  </button>
                  <span className="flex-1 text-center text-xs font-medium sm:text-sm">{settings.quantity}</span>
                  <button type="button" aria-label="Increase quantity" disabled={settings.quantity >= 999} onClick={() => updateSetting("quantity", Math.min(999, settings.quantity + 1))} className="flex h-full items-center border-l border-slate-200 px-3 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40">
                    <Plus size={12} />
                  </button>
                </div>
              </div>
              <SelectField label="Colour Profile" value={settings.color} onChange={(value) => updateSetting("color", value)} options={["Black & White", "Colour"]} />
              <SelectField label="Format / Print Sides" value={settings.sides} onChange={(value) => updateSetting("sides", value)} options={["Front only", "Front and back"]} />
              <SelectField label="Binding Type" value={settings.binding} onChange={(value) => updateSetting("binding", value)} options={["No binding", "Staple binding", "Spiral binding", "Comb binding"]} />
              <SelectField label="Page Layout (N-up)" value={settings.layout} onChange={(value) => updateSetting("layout", value)} options={["1 Page / Sheet", "2 Pages / Sheet", "4 Pages / Sheet"]} />
              <SelectField label="Lamination" value={settings.finishing} onChange={(value) => updateSetting("finishing", value)} options={["No extra service", "Document lamination", "Glossy cover"]} />
              <SelectField label="Orientation" value={settings.orientation} onChange={(value) => updateSetting("orientation", value)} options={["Portrait", "Landscape"]} />
              <label className="block min-w-0">
                <span className="mb-1.5 block text-xs sm:text-sm font-bold uppercase tracking-wide text-slate-500">Page Range</span>
                <input value={settings.pageRange} onChange={(event) => updateSetting("pageRange", event.target.value)} placeholder="All or e.g. 1-5, 8" className="h-8 w-full rounded-md border border-slate-300 bg-white px-3 text-xs outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100 sm:h-11 sm:text-sm" />
              </label>
              <label className="block min-w-0">
                <span className="mb-1.5 block text-xs sm:text-sm font-bold uppercase tracking-wide text-slate-500">Instructions</span>
                <input value={settings.instructions} onChange={(event) => updateSetting("instructions", event.target.value)} placeholder="e.g. staple at top-left" maxLength={300} className="h-8 w-full rounded-md border border-slate-300 bg-white px-3 text-xs outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100 sm:h-11 sm:text-sm" />
              </label>
            </div>
          </section>
        </div>

        <section className="bottom-0 z-20 mt-2 flex flex-col justify-between gap-3 border-t border-slate-200 bg-white/95 px-4 py-3 shadow-[0_-5px_20px_rgba(15,23,42,0.04)] backdrop-blur sm:sticky sm:mt-6 sm:flex-row sm:items-center">
          <div>
            <p className="text-sm font-semibold text-slate-800">
              {documents.length > 0 ? `${documents.length} Document(s) Verified` : "No document uploaded"}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {settings.quantity} set(s) • {settings.sides} • Laser finish
            </p>
            {error && <p role="alert" className="mt-1 text-xs font-semibold text-rose-600">{error}</p>}
          </div>
          <div className="flex gap-2 max-sm:justify-between">
            <button type="button" onClick={() => router.back()} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-4 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 sm:h-11">
              <ChevronLeft size={16} />
              Back
            </button>
            <button type="button" onClick={continueToStore} className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-linear-to-r from-sky-700 to-blue-600 px-4 text-sm font-semibold text-white shadow-sm transition hover:brightness-110 sm:h-11">
              Continue
              <ChevronRight size={14} />
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}

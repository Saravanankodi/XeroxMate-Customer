"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  LoaderCircle,
  Minus,
  Plus,
  Trash2,
} from "lucide-react";

import OrderStepper from "@/components/layout/OrderStepper";
import DocumentUploadPanel, {
  type PendingUploadItem,
} from "@/components/order/DocumentUploadPanel";
import {
  DEFAULT_PRINT_SETTINGS,
  addOrderDocument,
  removeOrderDocument,
  type PrintSettings,
  type UploadedDocumentDraft,
  updateDocumentAnalysis,
  updateDocumentPageCount,
  updateDocumentPrinting,
  updateDocumentSettings,
  useOrderDraft,
} from "@/lib/order-draft";
import {
  LAYOUT_OPTIONS,
  PAPER_OPTIONS,
  buildPrintingSelection,
  formatPaperSize,
  selectionsEqual,
} from "@/lib/printing-options";
import type { PrintEstimate } from "@/server/printing/types";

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
  const [pending, setPending] = useState<PendingUploadItem[]>([]);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [calculateNonce, setCalculateNonce] = useState(0);
  const documents = draft.documents;
  const activeDocument =
    documents.find((doc) => doc.fileKey === activeKey) ?? documents[0] ?? null;
  const settings = activeDocument?.settings ?? DEFAULT_PRINT_SETTINGS;
  const hasVerifiedAnalysis = Boolean(activeDocument?.analysis);
  const totalSize = documents.reduce((sum, doc) => sum + doc.fileSize, 0);
  const analysisInFlight = useRef<Set<string>>(new Set());
  const calculateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const documentKeys = documents.map((doc) => doc.fileKey).join("|");
  const calculationSignature = documents
    .map((doc) =>
      doc.analysis
        ? `${doc.fileKey}:${doc.analysis.id}:${doc.settings ? JSON.stringify(doc.settings) : ""}`
        : doc.fileKey
    )
    .join("|");

  useEffect(() => {
    for (const doc of documents) {
      if (doc.analysis || doc.analysisError) continue;
      if (analysisInFlight.current.has(doc.fileKey)) continue;
      analysisInFlight.current.add(doc.fileKey);

      void (async () => {
        try {
          const response = await fetch("/api/printing/analyze", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              fileKey: doc.fileKey,
              fileName: doc.fileName,
              fileType: doc.fileType,
              fileSize: doc.fileSize,
            }),
          });
          const payload = (await response.json().catch(() => null)) as
            | { analysis?: UploadedDocumentDraft["analysis"]; error?: string }
            | null;

          if (!response.ok || !payload?.analysis) {
            updateDocumentAnalysis(
              doc.fileKey,
              null,
              payload?.error ?? "Unable to verify the page count for this document."
            );
            return;
          }
          updateDocumentAnalysis(doc.fileKey, payload.analysis, null);
        } catch {
          updateDocumentAnalysis(
            doc.fileKey,
            null,
            "Unable to verify the page count for this document."
          );
        } finally {
          analysisInFlight.current.delete(doc.fileKey);
        }
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentKeys]);

  useEffect(() => {
    if (calculateTimer.current) {
      clearTimeout(calculateTimer.current);
      calculateTimer.current = null;
    }

    const pending = documents.filter((doc) => {
      if (!doc.analysis || !doc.settings) return false;
      if (!doc.printing) return true;
      const selection = buildPrintingSelection(doc, doc.settings);
      if (!selectionsEqual(doc.printing, selection)) return true;
      return !doc.paperPreview && !doc.printingError;
    });
    if (pending.length === 0) return;

    calculateTimer.current = setTimeout(() => {
      for (const doc of pending) {
        const settingsForDoc = doc.settings ?? DEFAULT_PRINT_SETTINGS;
        const selection = buildPrintingSelection(doc, settingsForDoc);
        if (!selection) continue;

        void (async () => {
          try {
            const response = await fetch("/api/printing/calculate", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(selection),
            });
            const payload = (await response.json().catch(() => null)) as
              | (PrintEstimate & { error?: string })
              | null;

            if (!response.ok || !payload) {
              updateDocumentPrinting(doc.fileKey, {
                selection,
                preview: null,
                error: payload?.error ?? "Paper pricing is unavailable for this document.",
              });
              return;
            }

            updateDocumentPrinting(doc.fileKey, {
              selection,
              preview: payload,
              error: null,
            });
          } catch {
            updateDocumentPrinting(doc.fileKey, {
              selection,
              preview: null,
              error: "Unable to calculate the paper price for this document.",
            });
          }
        })();
      }
    }, 450);

    return () => {
      if (calculateTimer.current) {
        clearTimeout(calculateTimer.current);
        calculateTimer.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calculationSignature, calculateNonce]);

  function updateSetting<K extends keyof PrintSettings>(key: K, value: PrintSettings[K]) {
    if (!activeDocument) return;
    updateDocumentSettings(activeDocument.fileKey, { ...settings, [key]: value });
  }

  function handleDocumentAdded(document: UploadedDocumentDraft) {
    setError("");
    addOrderDocument(document);
    setActiveKey(document.fileKey);
  }

  function handleDocumentRemoved(fileKey: string) {
    removeOrderDocument(fileKey);
    if (activeKey === fileKey) setActiveKey(null);
  }

  function retryDocumentPrinting(fileKey: string) {
    const doc = documents.find((item) => item.fileKey === fileKey);
    if (!doc) return;
    const selection =
      doc.printing ?? buildPrintingSelection(doc, doc.settings ?? DEFAULT_PRINT_SETTINGS);
    updateDocumentPrinting(fileKey, { selection, preview: null, error: null });
    setCalculateNonce((value) => value + 1);
  }

  function continueToStore() {
    if (documents.length === 0) {
      setError("Please upload and verify at least one document before continuing.");
      return;
    }
    const missingSpec = documents.some((doc) => !doc.settings);
    if (missingSpec) {
      setError("Please configure print specifications for every document before continuing.");
      return;
    }
    const missingPages = documents.some(
      (doc) => !doc.pageCount || doc.pageCount < 1
    );
    if (missingPages) {
      setError("Please set the page count for every document before continuing.");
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
            <DocumentUploadPanel
              documents={documents}
              onDocumentAdded={handleDocumentAdded}
              onDocumentRemoved={handleDocumentRemoved}
              onPendingChange={setPending}
            />

            <div className="hidden sm:block max-w-150">
              <p className="text-sm font-semibold uppercase tracking-wide text-slate-400">
                Loaded in Session
              </p>
              <div className="mt-3 space-y-2">
                {documents.length === 0 && pending.length === 0 && (
                  <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
                    <div className="shrink-0 rounded-lg bg-rose-50 p-2.5 text-rose-500">
                      <FileText size={18} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-800">No document selected</p>
                      <p className="mt-1 text-xs text-slate-400">Upload a file to start configuring</p>
                    </div>
                  </div>
                )}

                {pending.map((item) => (
                  <div key={item.id} className="flex items-center gap-3 rounded-xl border border-sky-200 bg-white p-3 shadow-sm">
                    <div className="shrink-0 rounded-lg bg-sky-50 p-2.5 text-sky-600">
                      <LoaderCircle size={18} className={item.status === "verifying" ? "" : "animate-spin"} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-800">{item.fileName}</p>
                      <p className="mt-1 text-xs text-slate-400">
                        {formatSize(item.fileSize)} •{" "}
                        {item.status === "verifying" ? "Verifying..." : `Uploading ${item.progress}%`}
                      </p>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200">
                        <div
                          className="h-full rounded-full bg-sky-500 transition-all"
                          style={{ width: `${item.status === "verifying" ? 100 : item.progress}%` }}
                        />
                      </div>
                    </div>
                  </div>
                ))}

                {documents.map((doc) => {
                  const isActive = activeDocument?.fileKey === doc.fileKey;
                  const isConfigured = Boolean(doc.paperPreview);
                  const hasError = Boolean(doc.analysisError || doc.printingError);
                  return (
                    <div
                      key={doc.fileKey}
                      className={`flex w-full items-center gap-3 rounded-xl border bg-white p-3 text-left shadow-sm transition ${
                        isActive
                          ? "border-blue-400 ring-1 ring-blue-100"
                          : "border-slate-200 hover:border-blue-200"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveKey(doc.fileKey)}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <div className={`shrink-0 rounded-lg p-2.5 ${isActive ? "bg-blue-50 text-blue-600" : "bg-rose-50 text-rose-500"}`}>
                          <FileText size={18} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-slate-800">{doc.fileName}</p>
                          <p className="mt-1 text-xs text-slate-400">
                            {formatSize(doc.fileSize)} • {doc.pageCount ?? "—"} pages •{" "}
                            {doc.settings?.quantity ?? 1} set(s)
                          </p>
                          {doc.analysisError && (
                            <p className="mt-1 flex items-center gap-1 text-[10px] font-semibold text-amber-600">
                              <AlertTriangle size={10} />
                              Page verification unavailable — using estimated pages
                            </p>
                          )}
                        </div>
                      </button>
                      {isActive ? (
                        <span className="shrink-0 rounded bg-blue-50 px-2 py-1 text-[10px] font-semibold text-blue-700">
                          Configuring
                        </span>
                      ) : isConfigured ? (
                        <CheckCircle2 size={20} className="shrink-0 text-emerald-500" />
                      ) : hasError ? (
                        <AlertTriangle size={18} className="shrink-0 text-amber-500" />
                      ) : (
                        <LoaderCircle size={16} className="shrink-0 animate-spin text-slate-400" />
                      )}
                      <button
                        type="button"
                        aria-label={`Remove ${doc.fileName}`}
                        title="Remove document"
                        onClick={() => handleDocumentRemoved(doc.fileKey)}
                        className="shrink-0 rounded-md p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="mb-5 flex items-center justify-between gap-3 border-b border-slate-100 pb-1">
              <div className="min-w-0">
                <p className="max-w-50 truncate text-xs font-medium text-slate-700 sm:text-sm">
                  Applied to: {activeDocument ? activeDocument.fileName : "Select a document"}
                </p>
                <span className="mt-1 flex items-center gap-2 text-[9px] text-slate-400 sm:text-xs">
                  {activeDocument ? `${activeDocument.pageCount ?? "—"} pages` : `${documents.length} file(s)`}
                  <div className="h-1.5 w-1.5 rounded-full bg-[#CBD5E1]" />
                  {formatSize(activeDocument?.fileSize ?? totalSize)}
                  <div className="h-1.5 w-1.5 rounded-full bg-[#CBD5E1]" />
                  <span className="w-fit rounded-sm bg-[#E0F2FEB2] px-2 py-1 text-[9px] text-primary sm:text-xs">
                    Per-file spec
                  </span>
                </span>
              </div>
              <span className="shrink-0 rounded bg-sky-50 px-2 py-1 text-[11px] font-semibold text-sky-700">
                {activeDocument ? "EDITING" : "NO FILE"}
              </span>
            </div>

            {documents.length > 1 && (
              <div className="mb-4 flex flex-wrap gap-2">
                {documents.map((doc, index) => {
                  const isActive = activeDocument?.fileKey === doc.fileKey;
                  return (
                    <button
                      key={doc.fileKey}
                      type="button"
                      onClick={() => setActiveKey(doc.fileKey)}
                      className={`inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                        isActive
                          ? "border-blue-500 bg-blue-50 text-blue-700"
                          : "border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:bg-blue-50/50"
                      }`}
                    >
                      <FileText size={12} />
                      <span className="max-w-40 truncate">
                        {index + 1}. {doc.fileName}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {activeDocument ? (
              <>
              <div className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-2">
              <SelectField label="Paper Type" value={settings.paper} onChange={(value) => updateSetting("paper", value)} options={[...PAPER_OPTIONS]} />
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
              <label className="block min-w-0">
                <span className="mb-1.5 block text-xs sm:text-sm font-bold uppercase tracking-wide text-slate-500">
                  Document Pages {hasVerifiedAnalysis && <span className="normal-case text-emerald-600">(verified)</span>}
                </span>
                <input
                  type="number"
                  min={1}
                  max={5000}
                  value={activeDocument.pageCount ?? 1}
                  readOnly={hasVerifiedAnalysis}
                  disabled={hasVerifiedAnalysis}
                  onChange={(event) =>
                    updateDocumentPageCount(activeDocument.fileKey, Number(event.target.value))
                  }
                  className="h-8 w-full rounded-md border border-slate-300 bg-white px-3 text-xs outline-none transition read-only:bg-slate-50 read-only:text-slate-500 disabled:cursor-not-allowed focus:border-blue-500 focus:ring-2 focus:ring-blue-100 sm:h-11 sm:text-sm"
                />
              </label>
              <SelectField label="Colour Profile" value={settings.color} onChange={(value) => updateSetting("color", value)} options={["Black & White", "Colour"]} />
              <SelectField label="Format / Print Sides" value={settings.sides} onChange={(value) => updateSetting("sides", value)} options={["Front only", "Front and back"]} />
              <SelectField label="Binding Type" value={settings.binding} onChange={(value) => updateSetting("binding", value)} options={["No binding", "Staple binding", "Spiral binding", "Comb binding"]} />
              <SelectField label="Page Layout (N-up)" value={settings.layout} onChange={(value) => updateSetting("layout", value)} options={[...LAYOUT_OPTIONS]} />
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

              <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                {activeDocument.analysis ? (
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-slate-600">
                      <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">
                        <CheckCircle2 size={12} />
                        {activeDocument.analysis.pageCount} pages verified
                      </span>
                      <span className="text-slate-400">
                        Detected:{" "}
                        {activeDocument.analysis.detectedPaperSizes
                          .map((size) => formatPaperSize(size))
                          .join(", ") || "unknown"}
                      </span>
                      {activeDocument.analysis.hasMixedSizes && (
                        <span className="font-semibold text-amber-600">mixed sizes</span>
                      )}
                    </div>

                    {activeDocument.paperPreview ? (
                      <div className="space-y-0.5 text-slate-600">
                        <p>
                          {activeDocument.paperPreview.calculation.printedSidesPerCopy} printed side(s)
                          {" "}→ {activeDocument.paperPreview.calculation.sheetsPerCopy} sheet(s) per copy
                          × {activeDocument.paperPreview.calculation.copies} ={" "}
                          <span className="font-semibold text-slate-800">
                            {activeDocument.paperPreview.calculation.billableSheets} sheet(s)
                          </span>
                        </p>
                        <p>
                          {activeDocument.paperPreview.selection.paperSize} paper ·{" "}
                          ₹{activeDocument.paperPreview.pricing.pricePerSheet.toFixed(2)} / sheet ·{" "}
                          <span className="font-semibold text-slate-800">
                            ₹{activeDocument.paperPreview.calculation.totalPaperCost.toFixed(2)}
                          </span>{" "}
                          paper cost
                        </p>
                        <p className="text-[10px] text-slate-400">
                          Pricing version {activeDocument.paperPreview.pricing.version}
                        </p>
                      </div>
                    ) : activeDocument.printingError ? (
                      <div className="space-y-1.5">
                        <p className="flex items-start gap-1.5 text-amber-700">
                          <AlertTriangle size={12} className="mt-0.5 shrink-0" />
                          {activeDocument.printingError} Standard per-page pricing will be used
                          for this file.
                        </p>
                        <button
                          type="button"
                          onClick={() => retryDocumentPrinting(activeDocument.fileKey)}
                          className="rounded border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-amber-700 transition hover:bg-amber-50"
                        >
                          Retry paper pricing
                        </button>
                      </div>
                    ) : (
                      <p className="flex items-center gap-1.5 text-slate-500">
                        <LoaderCircle size={12} className="animate-spin" />
                        Calculating paper and sheet cost…
                      </p>
                    )}
                  </div>
                ) : activeDocument.analysisError ? (
                  <p className="flex items-start gap-1.5 text-amber-700">
                    <AlertTriangle size={12} className="mt-0.5 shrink-0" />
                    {activeDocument.analysisError} The estimated page count will be used and you can
                    edit it manually.
                  </p>
                ) : (
                  <p className="flex items-center gap-1.5 text-slate-500">
                    <LoaderCircle size={12} className="animate-spin" />
                    Verifying page count from the rendered document…
                  </p>
                )}
              </div>
              </>
            ) : (
              <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center">
                <FileText size={22} className="mx-auto text-slate-400" />
                <p className="mt-2 text-sm font-medium text-slate-600">No document ready to configure</p>
                <p className="mt-1 text-xs text-slate-400">
                  Upload a file above, then select it to set its print specifications.
                </p>
              </div>
            )}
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

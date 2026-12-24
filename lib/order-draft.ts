import { useSyncExternalStore } from "react";

import type { FulfillmentMode } from "@/data/store-types";
import type {
  DocumentAnalysisSummary,
  PrintEstimate,
  PrintingSelection,
} from "@/server/printing/types";
import type { CustomerAddress } from "@/types/customer";

export type PrintSettings = {
  paper: string;
  color: string;
  sides: string;
  binding: string;
  layout: string;
  finishing: string;
  orientation: string;
  quantity: number;
  pageRange: string;
  instructions: string;
};

export const DEFAULT_PRINT_SETTINGS: PrintSettings = {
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

export type UploadedDocumentDraft = {
  /** R2 object key (customer-scoped). Only verified uploads should be stored here. */
  fileKey: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  pageCount: number | null;
  verifiedAt: string;
  /** Per-document print settings. Each uploaded file can be configured independently. */
  settings?: PrintSettings;
  /** Server-rendered PDF analysis; authoritative page count and source sizes. */
  analysis?: DocumentAnalysisSummary | null;
  /** Paper-based printing selection for this document. */
  printing?: PrintingSelection | null;
  /** Last server-calculated estimate (sheet count, paper cost, pricing version). */
  paperPreview?: PrintEstimate | null;
  /** Shop the current paper preview/pricing was calculated against. */
  pricedShopId?: string | null;
  /** Human-readable analysis error, if any. */
  analysisError?: string | null;
  /** Human-readable paper-pricing error, if any. */
  printingError?: string | null;
};

export type OrderDraft = {
  /** Verified uploaded documents. Never store raw file bytes here. */
  documents: UploadedDocumentDraft[];
  /** Legacy single-file fields kept for compatibility with existing UI; derived from documents[0]. */
  fileName?: string;
  fileSize?: number;
  pageCount: number;
  settings?: PrintSettings;
  shopId?: string;
  shopName?: string;
  shopAddress?: string;
  fulfillment?: FulfillmentMode;
  /** Human-readable delivery address for display. */
  deliveryAddress?: string;
  /** Structured delivery address snapshot used to build the order payload. */
  deliveryAddressDetails?: CustomerAddress | null;
  wrapper: boolean;
  deliveryFee: number;
  wrapperFee: number;
  printingCost: number;
  operatorNotes?: string;
};

const STORAGE_KEY = "xeroxmate-order-draft";

const EMPTY_DRAFT: OrderDraft = {
  documents: [],
  pageCount: 0,
  wrapper: false,
  deliveryFee: 0,
  wrapperFee: 0,
  printingCost: 0,
};

let cachedDraft: OrderDraft | null = null;
const listeners = new Set<() => void>();

let pendingHandoffFiles: File[] = [];

export function setPendingUploadHandoff(files: File[]) {
  pendingHandoffFiles = files;
}

export function consumePendingUploadHandoff() {
  const files = pendingHandoffFiles;
  pendingHandoffFiles = [];
  return files;
}

function normalizePrintSettings(
  input: Partial<PrintSettings> | null | undefined
): PrintSettings | undefined {
  if (!input || typeof input !== "object") return undefined;

  const text = (value: unknown, fallback: string) =>
    typeof value === "string" && value.trim() ? value : fallback;

  return {
    paper: text(input.paper, DEFAULT_PRINT_SETTINGS.paper),
    color: text(input.color, DEFAULT_PRINT_SETTINGS.color),
    sides: text(input.sides, DEFAULT_PRINT_SETTINGS.sides),
    binding: text(input.binding, DEFAULT_PRINT_SETTINGS.binding),
    layout: text(input.layout, DEFAULT_PRINT_SETTINGS.layout),
    finishing: text(input.finishing, DEFAULT_PRINT_SETTINGS.finishing),
    orientation: text(input.orientation, DEFAULT_PRINT_SETTINGS.orientation),
    quantity:
      typeof input.quantity === "number" && input.quantity > 0
        ? input.quantity
        : DEFAULT_PRINT_SETTINGS.quantity,
    pageRange: text(input.pageRange, DEFAULT_PRINT_SETTINGS.pageRange),
    instructions:
      typeof input.instructions === "string" ? input.instructions : "",
  };
}

function normalizeDraft(input: Partial<OrderDraft> | null | undefined): OrderDraft {
  const documents = Array.isArray(input?.documents)
    ? input.documents
        .filter(
          (doc): doc is UploadedDocumentDraft =>
            !!doc &&
            typeof doc === "object" &&
            typeof doc.fileKey === "string" &&
            typeof doc.fileName === "string" &&
            typeof doc.fileType === "string" &&
            typeof doc.fileSize === "number" &&
            typeof doc.verifiedAt === "string"
        )
        .map((doc) => ({
          ...doc,
          pageCount:
            typeof doc.pageCount === "number" && doc.pageCount > 0
              ? doc.pageCount
              : 1,
          settings: normalizePrintSettings(doc.settings) ?? DEFAULT_PRINT_SETTINGS,
        }))
    : [];

  const primary = documents[0];
  const pageCount =
    typeof input?.pageCount === "number" && input.pageCount > 0
      ? input.pageCount
      : documents.reduce((sum, doc) => sum + (doc.pageCount ?? 0), 0);

  return {
    ...EMPTY_DRAFT,
    ...input,
    documents,
    fileName: primary?.fileName ?? input?.fileName,
    fileSize: primary?.fileSize ?? input?.fileSize,
    pageCount,
  };
}

function readStoredDraft(): OrderDraft {
  if (typeof window === "undefined") return EMPTY_DRAFT;

  if (cachedDraft) return cachedDraft;

  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);

    if (raw) {
      const parsed = JSON.parse(raw) as Partial<OrderDraft>;
      const normalized = normalizeDraft(parsed);
      // Paper previews/prices are derived server-side and ephemeral; recompute
      // them on load so stale prices or transient errors are not persisted.
      cachedDraft = {
        ...normalized,
        documents: normalized.documents.map((doc) => ({
          ...doc,
          printing: null,
          paperPreview: null,
          pricedShopId: null,
          printingError: null,
        })),
      };
    } else {
      cachedDraft = EMPTY_DRAFT;
    }
  } catch {
    cachedDraft = EMPTY_DRAFT;
  }

  return cachedDraft;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emit() {
  for (const listener of listeners) listener();
}

export function updateOrderDraft(patch: Partial<OrderDraft>) {
  const next = normalizeDraft({ ...readStoredDraft(), ...patch });
  cachedDraft = next;

  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    cachedDraft = next;
  }

  emit();
}

function summarizePageCount(documents: UploadedDocumentDraft[]) {
  return documents.reduce((sum, doc) => sum + (doc.pageCount ?? 0), 0);
}

/**
 * Append a verified document using the freshest store value so concurrent
 * uploads completing in the same tick cannot overwrite each other.
 */
export function addOrderDocument(document: UploadedDocumentDraft) {
  const current = readStoredDraft();
  if (current.documents.some((doc) => doc.fileKey === document.fileKey)) return;
  const withSettings: UploadedDocumentDraft = {
    ...document,
    settings: document.settings ?? DEFAULT_PRINT_SETTINGS,
  };
  const documents = [...current.documents, withSettings];
  updateOrderDraft({ documents, pageCount: summarizePageCount(documents) });
}

export function removeOrderDocument(fileKey: string) {
  const current = readStoredDraft();
  const documents = current.documents.filter((doc) => doc.fileKey !== fileKey);
  updateOrderDraft({ documents, pageCount: summarizePageCount(documents) });
}

/**
 * Update print settings for a single uploaded document (the freshest stored copy),
 * keeping each file's specification independent.
 */
export function updateDocumentSettings(fileKey: string, settings: PrintSettings) {
  const current = readStoredDraft();
  if (!current.documents.some((doc) => doc.fileKey === fileKey)) return;
  const documents = current.documents.map((doc) =>
    doc.fileKey === fileKey
      ? {
          ...doc,
          settings,
          printing: null,
          paperPreview: null,
          pricedShopId: null,
          printingError: null,
        }
      : doc
  );
  updateOrderDraft({ documents, settings });
}

/**
 * Override the detected page count for a single document. PDFs are normally
 * exact and images are one page, but this preserves a manual correction path for
 * unusual files.
 */
export function updateDocumentPageCount(fileKey: string, pageCount: number) {
  const current = readStoredDraft();
  if (!current.documents.some((doc) => doc.fileKey === fileKey)) return;
  const normalized = Math.min(5000, Math.max(1, Math.round(pageCount)));
  const documents = current.documents.map((doc) =>
    doc.fileKey === fileKey ? { ...doc, pageCount: normalized } : doc
  );
  updateOrderDraft({ documents, pageCount: summarizePageCount(documents) });
}

/**
 * Store the server-side analysis for a document. The analysis page count becomes
 * the authoritative page count used for pricing.
 */
export function updateDocumentAnalysis(
  fileKey: string,
  analysis: DocumentAnalysisSummary | null,
  error: string | null = null
) {
  const current = readStoredDraft();
  if (!current.documents.some((doc) => doc.fileKey === fileKey)) return;
  const documents = current.documents.map((doc) =>
    doc.fileKey === fileKey
      ? {
          ...doc,
          analysis,
          analysisError: error,
          printingError: null,
          pageCount: analysis ? analysis.pageCount : doc.pageCount,
        }
      : doc
  );
  updateOrderDraft({ documents, pageCount: summarizePageCount(documents) });
}

/**
 * Store the paper printing selection and its server-calculated estimate. The
 * estimate page count is authoritative for this document.
 */
export function updateDocumentPrinting(
  fileKey: string,
  update: {
    selection: PrintingSelection | null;
    preview: PrintEstimate | null;
    error: string | null;
    shopId?: string | null;
  }
) {
  const current = readStoredDraft();
  if (!current.documents.some((doc) => doc.fileKey === fileKey)) return;
  const documents = current.documents.map((doc) => {
    if (doc.fileKey !== fileKey) return doc;
    const pageCount =
      update.preview?.analysis.pageCount ?? doc.analysis?.pageCount ?? doc.pageCount;
    return {
      ...doc,
      printing: update.selection,
      paperPreview: update.selection ? update.preview : null,
      pricedShopId: update.selection ? (update.shopId ?? doc.pricedShopId ?? null) : null,
      printingError: update.error,
      pageCount,
    };
  });
  updateOrderDraft({ documents, pageCount: summarizePageCount(documents) });
}

export function resetOrderDraft() {
  cachedDraft = EMPTY_DRAFT;

  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
    window.sessionStorage.removeItem("xeroxmate-fulfillment");
  } catch {
    return;
  }

  emit();
}

export function useOrderDraft() {
  const draft = useSyncExternalStore(
    subscribe,
    readStoredDraft,
    () => EMPTY_DRAFT,
  );

  return {
    draft,
    updateDraft: updateOrderDraft,
    resetDraft: resetOrderDraft,
  };
}

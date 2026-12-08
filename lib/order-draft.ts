import { useSyncExternalStore } from "react";

import type { FulfillmentMode } from "@/data/store-types";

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

export type UploadedDocumentDraft = {
  /** R2 object key (customer-scoped). Only verified uploads should be stored here. */
  fileKey: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  pageCount: number | null;
  verifiedAt: string;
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
  deliveryAddress?: string;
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

function normalizeDraft(input: Partial<OrderDraft> | null | undefined): OrderDraft {
  const documents = Array.isArray(input?.documents)
    ? input.documents.filter(
        (doc): doc is UploadedDocumentDraft =>
          !!doc &&
          typeof doc === "object" &&
          typeof doc.fileKey === "string" &&
          typeof doc.fileName === "string" &&
          typeof doc.fileType === "string" &&
          typeof doc.fileSize === "number" &&
          typeof doc.verifiedAt === "string"
      )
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
      cachedDraft = normalizeDraft(parsed);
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

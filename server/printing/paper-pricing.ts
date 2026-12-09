import "server-only";

import { Timestamp } from "firebase-admin/firestore";

import { getAdminDb } from "@/server/firebase/admin";
import { PrintingError } from "@/server/printing/errors";
import { isPaperSize } from "@/server/printing/paper-size";
import {
  type PaperPriceRecord,
  type PaperSize,
} from "@/server/printing/types";

export const PAPER_PRICES_COLLECTION = "paperPrices";

const CACHE_TTL_MS = Math.max(
  0,
  Number.parseInt(process.env.PRINTING_PRICE_CACHE_TTL_MS ?? "30000", 10) || 30000
);

type PaperPriceData = Record<string, unknown>;

type CacheEntry = {
  expiresAt: number;
  records: PaperPriceRecord[];
};

let cache: CacheEntry | null = null;

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function asBoolean(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true") return true;
    if (normalized === "false") return false;
  }
  return false;
}

function asIsoDate(value: unknown): string | null {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  // Firestore accepts ISO strings for date fields; keep them when valid.
  if (typeof value === "string") {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return null;
}

function toRecord(id: string, data: PaperPriceData): PaperPriceRecord | null {
  const paperSize = asString(data.paperSize ?? data.size).toUpperCase();
  if (!isPaperSize(paperSize)) return null;

  const pricePerSheet = asNumber(data.pricePerSheet, Number.NaN);
  const effectiveFrom = asIsoDate(data.effectiveFrom);

  return {
    id,
    paperSize,
    gsm: Math.max(0, Math.round(asNumber(data.gsm, 0))),
    paperType: asString(data.paperType) || "standard",
    pricePerSheet: Number.isFinite(pricePerSheet) ? pricePerSheet : Number.NaN,
    currency: "INR",
    isActive: asBoolean(data.isActive),
    version: asString(data.version) || id,
    effectiveFrom,
  };
}

function isEffective(record: PaperPriceRecord, now: number): boolean {
  if (!record.effectiveFrom) return true;
  const at = new Date(record.effectiveFrom).getTime();
  return Number.isNaN(at) || at <= now;
}

async function loadActiveRecords(): Promise<PaperPriceRecord[]> {
  const now = Date.now();
  if (cache && cache.expiresAt > now) return cache.records;

  const snapshot = await getAdminDb()
    .collection(PAPER_PRICES_COLLECTION)
    .where("isActive", "==", true)
    .get();

  const records: PaperPriceRecord[] = [];
  for (const doc of snapshot.docs) {
    const record = toRecord(doc.id, (doc.data() ?? {}) as PaperPriceData);
    if (!record || !record.isActive) continue;
    if (!isEffective(record, now)) continue;
    if (!Number.isFinite(record.pricePerSheet) || record.pricePerSheet < 0) continue;
    records.push(record);
  }

  records.sort((a, b) => {
    const aAt = a.effectiveFrom ? new Date(a.effectiveFrom).getTime() : 0;
    const bAt = b.effectiveFrom ? new Date(b.effectiveFrom).getTime() : 0;
    return bAt - aAt;
  });

  if (CACHE_TTL_MS > 0) {
    cache = { expiresAt: now + CACHE_TTL_MS, records };
  }
  return records;
}

/** Active, currently-effective paper prices, newest effective version per size. */
export async function listActivePaperPrices(): Promise<PaperPriceRecord[]> {
  const records = await loadActiveRecords();
  const seen = new Set<PaperSize>();
  const latest: PaperPriceRecord[] = [];
  for (const record of records) {
    if (seen.has(record.paperSize)) continue;
    seen.add(record.paperSize);
    latest.push(record);
  }
  latest.sort((a, b) => a.paperSize.localeCompare(b.paperSize));
  return latest;
}

/** Resolve the currently-effective price for a paper size (server-trusted). */
export async function getActivePaperPrice(paperSize: PaperSize): Promise<PaperPriceRecord> {
  const records = await loadActiveRecords();
  const record = records.find((entry) => entry.paperSize === paperSize);

  if (!record) {
    throw new PrintingError(
      "PAPER_PRICE_NOT_CONFIGURED",
      `Paper pricing is not configured for ${paperSize}. Please contact the operator.`
    );
  }
  if (!Number.isFinite(record.pricePerSheet) || record.pricePerSheet < 0) {
    throw new PrintingError(
      "PAPER_PRICE_INVALID",
      `Paper pricing for ${paperSize} is invalid.`
    );
  }

  return record;
}

/** Test/ops helper to invalidate the in-memory price cache. */
export function clearPaperPriceCache() {
  cache = null;
}

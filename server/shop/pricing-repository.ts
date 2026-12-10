import "server-only";

import { Timestamp } from "firebase-admin/firestore";

import { getAdminDb } from "@/server/firebase/admin";
import { SHOPS_COLLECTION } from "@/server/order/order-types";
import { PrintingError } from "@/server/printing/errors";
import type { PaperSize } from "@/server/printing/types";

/**
 * Shop-owned pricing lives in `shops/{shopId}/pricingAndServices`.
 *
 * Paper docs:   { itemId: "a4", variant: "bw" | "color", price: "0.75", ... }
 * Service docs: { itemId: "lamination", variant: "binding" | "finishing", price: "0", ... }
 */
export const PRICING_SUBCOLLECTION = "pricingAndServices";

export type PaperColorMode = "bw" | "color";
export type ServiceVariant = "binding" | "finishing";

export type NormalizedPriceEntry = {
  id: string;
  itemId: string;
  name: string;
  serviceType: string;
  variant: string;
  price: number;
  isActive: boolean;
  version: string;
};

export type ShopPricingConfig = {
  shopId: string;
  paper: NormalizedPriceEntry[];
  services: NormalizedPriceEntry[];
};

export type ResolvedPaperPrice = {
  pricePerSheet: number;
  priceId: string;
  version: string;
  name: string;
};

export type ResolvedServicePrice = {
  price: number;
  priceId: string;
  version: string;
  name: string;
};

const CACHE_TTL_MS = Math.max(
  0,
  Number.parseInt(process.env.SHOP_PRICING_CACHE_TTL_MS ?? "30000", 10) || 30000
);

type CacheEntry = { expiresAt: number; config: ShopPricingConfig };
const cache = new Map<string, CacheEntry>();

type PricingData = Record<string, unknown>;

const PAPER_SIZE_BY_ITEM_ID: Record<string, PaperSize> = {
  a4: "A4",
  a3: "A3",
  a5: "A5",
  letter: "Letter",
  legal: "Legal",
};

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

function asVersion(value: unknown, fallback: string): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string" && value.trim()) return value.trim();
  return fallback;
}

export function normalizeText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function paperSizeForEntry(entry: NormalizedPriceEntry): PaperSize | null {
  const byItemId = PAPER_SIZE_BY_ITEM_ID[entry.itemId];
  if (byItemId) return byItemId;

  const haystack = normalizeText(`${entry.itemId} ${entry.name} ${entry.serviceType}`);
  for (const [key, size] of Object.entries(PAPER_SIZE_BY_ITEM_ID)) {
    if (haystack.includes(key)) return size;
  }
  return null;
}

function colorModeForEntry(entry: NormalizedPriceEntry): PaperColorMode {
  const variant = normalizeText(entry.variant);
  if (variant.includes("color") || variant.includes("colour")) return "color";
  if (variant.includes("bw") || variant.includes("black")) return "bw";

  const haystack = normalizeText(`${entry.serviceType} ${entry.name}`);
  if (haystack.includes("color") || haystack.includes("colour")) return "color";
  return "bw";
}

function toEntry(id: string, data: PricingData): NormalizedPriceEntry {
  return {
    id,
    itemId: asString(data.itemId).trim().toLowerCase(),
    name: asString(data.name).trim(),
    serviceType: asString(data.serviceType).trim(),
    variant: asString(data.variant).trim().toLowerCase(),
    price: asNumber(data.price, Number.NaN),
    isActive: asBoolean(data.isActive),
    version: asVersion(data.updatedAt, id),
  };
}

function classify(entries: NormalizedPriceEntry[]): {
  paper: NormalizedPriceEntry[];
  services: NormalizedPriceEntry[];
} {
  const paper: NormalizedPriceEntry[] = [];
  const services: NormalizedPriceEntry[] = [];

  for (const entry of entries) {
    if (paperSizeForEntry(entry)) {
      paper.push(entry);
      continue;
    }
    if (entry.variant === "binding" || entry.variant === "finishing") {
      services.push(entry);
    }
  }

  return { paper, services };
}

async function loadConfig(shopId: string): Promise<ShopPricingConfig> {
  const snapshot = await getAdminDb()
    .collection(SHOPS_COLLECTION)
    .doc(shopId)
    .collection(PRICING_SUBCOLLECTION)
    .get();

  const entries = snapshot.docs
    .map((doc) => toEntry(doc.id, (doc.data() ?? {}) as PricingData))
    .filter((entry) => entry.isActive && Number.isFinite(entry.price) && entry.price >= 0);

  const { paper, services } = classify(entries);
  return { shopId, paper, services };
}

/** Read + normalize a shop's pricingAndServices subcollection (short TTL cache). */
export async function getShopPricingConfig(shopId: string): Promise<ShopPricingConfig> {
  const now = Date.now();
  const cached = cache.get(shopId);
  if (cached && cached.expiresAt > now) return cached.config;

  const config = await loadConfig(shopId);
  if (CACHE_TTL_MS > 0) {
    cache.set(shopId, { expiresAt: now + CACHE_TTL_MS, config });
  }
  return config;
}

function matchPaper(
  config: ShopPricingConfig,
  paperSize: PaperSize,
  colorMode: PaperColorMode
): NormalizedPriceEntry | null {
  const sameSize = config.paper.filter((entry) => paperSizeForEntry(entry) === paperSize);
  if (sameSize.length === 0) return null;

  const exact = sameSize.find((entry) => colorModeForEntry(entry) === colorMode);
  if (exact) return exact;

  const fallback = sameSize.find((entry) => colorModeForEntry(entry) === "bw");
  return fallback ?? sameSize[0] ?? null;
}

/** Non-throwing lookup used for display/derived shop pricing. */
export function findPaperPriceEntry(
  config: ShopPricingConfig,
  params: { paperSize: PaperSize; colorMode: PaperColorMode }
): NormalizedPriceEntry | null {
  return matchPaper(config, params.paperSize, params.colorMode);
}

export function resolvePaperPrice(
  config: ShopPricingConfig,
  params: { paperSize: PaperSize; colorMode: PaperColorMode }
): ResolvedPaperPrice {
  const entry = matchPaper(config, params.paperSize, params.colorMode);
  if (!entry) {
    throw new PrintingError(
      "PAPER_PRICE_NOT_CONFIGURED",
      `Paper pricing is not configured for ${params.paperSize} at this shop. Please contact the shop.`
    );
  }
  if (!Number.isFinite(entry.price) || entry.price < 0) {
    throw new PrintingError(
      "PAPER_PRICE_INVALID",
      `Paper pricing for ${params.paperSize} is invalid at this shop.`
    );
  }

  return {
    pricePerSheet: entry.price,
    priceId: entry.id,
    version: entry.version,
    name: entry.name || entry.serviceType,
  };
}

function serviceMatches(entry: NormalizedPriceEntry, label: string): boolean {
  const normalizedLabel = normalizeText(label);
  if (!normalizedLabel || normalizedLabel.startsWith("no")) return false;

  const candidates = [entry.itemId, entry.name, entry.serviceType]
    .map(normalizeText)
    .filter(Boolean);

  return candidates.some(
    (candidate) =>
      normalizedLabel.includes(candidate) || candidate.includes(normalizedLabel)
  );
}

/** Resolve a binding/finishing service price by matching the selected label. */
export function resolveServicePrice(
  config: ShopPricingConfig,
  variant: ServiceVariant,
  label: string
): ResolvedServicePrice | null {
  if (!label.trim()) return null;

  const entry = config.services.find(
    (candidate) => candidate.variant === variant && serviceMatches(candidate, label)
  );
  if (!entry || !Number.isFinite(entry.price) || entry.price <= 0) return null;

  return {
    price: entry.price,
    priceId: entry.id,
    version: entry.version,
    name: entry.name || entry.serviceType,
  };
}

/** Test/ops helper to invalidate the in-memory shop pricing cache. */
export function clearShopPricingCache(shopId?: string) {
  if (shopId) cache.delete(shopId);
  else cache.clear();
}

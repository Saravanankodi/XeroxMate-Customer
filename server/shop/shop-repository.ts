import "server-only";

import { Timestamp } from "firebase-admin/firestore";

import {
  REVIEWS_COLLECTION,
  SHOPS_COLLECTION,
} from "@/server/order/order-types";
import { getAdminDb } from "@/server/firebase/admin";
import {
  findPaperPriceEntry,
  getShopPricingConfig,
  type ShopPricingConfig,
} from "@/server/shop/pricing-repository";
import type { PrintShopApi, ShopPricing } from "@/types/shop";

type ShopDocumentData = Record<string, unknown>;

function asString(value: unknown) {
  return typeof value === "string" ? value : "";
}

function asNumber(value: unknown, fallback = 0) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function asBoolean(value: unknown) {
  if (value === true) return true;
  if (value === false) return false;
  if (typeof value === "string") {
    const v = value.trim().toLowerCase();
    if (v === "true") return true;
    if (v === "false") return false;
  }
  return false;
}

function asIsoDate(value: unknown) {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  return typeof value === "string" ? value : null;
}

function getMap(data: ShopDocumentData, key: string): ShopDocumentData {
  const value = data[key];
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as ShopDocumentData)
    : {};
}

function pickFirstString(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function formatOpeningHours(openingHours: ShopDocumentData) {
  const fromDay = pickFirstString(openingHours.formDay, openingHours.fromDay);
  const toDay = pickFirstString(openingHours.toDay);
  const openTime = pickFirstString(openingHours.openingTime, openingHours.openTime);
  const closeTime = pickFirstString(openingHours.CloseTime, openingHours.closeTime);

  if (fromDay && toDay && openTime && closeTime) {
    return `${fromDay} - ${toDay} ${openTime} - ${closeTime}`;
  }
  if (openTime && closeTime) {
    return `${openTime} - ${closeTime}`;
  }
  return "";
}

function formatAddress(data: ShopDocumentData) {
  const address = getMap(data, "address");
  const line1 = pickFirstString(address.line1, data.addressLine1);
  const area = pickFirstString(address.area, data.locality);
  const city = pickFirstString(address.city);
  const state = pickFirstString(address.state);
  const pincode = pickFirstString(address.pincode, address.pin);

  const full = [line1, area, city, state, pincode].filter(Boolean).join(", ");
  return {
    address: full || asString(data.address),
    locality: area || city || asString(data.locality),
  };
}

function isVerificationApproved(data: ShopDocumentData) {
  const verificationStatus = pickFirstString(data.verificationStatus).toLowerCase();
  if (verificationStatus) return verificationStatus === "approved";

  // Legacy schema fallback.
  if (typeof data.isActive === "boolean") return data.isActive;
  if (typeof data.isActive === "string") return asBoolean(data.isActive);
  return false;
}

function isShopOpen(data: ShopDocumentData) {
  if (typeof data.isActive === "boolean") return data.isActive;
  if (typeof data.isActive === "string") return asBoolean(data.isActive);

  const profileStatus = pickFirstString(data.profilStatus, data.profileStatus).toLowerCase();
  const verificationStatus = pickFirstString(data.verificationStatus).toLowerCase();
  if (profileStatus || verificationStatus) {
    return profileStatus === "completed" && verificationStatus === "approved";
  }
  return false;
}

function derivePricing(
  data: ShopDocumentData,
  config: ShopPricingConfig
): ShopPricing {
  const fulfillment = getMap(data, "fulfillment");
  const topPricing = getMap(data, "pricing");

  // Derive the legacy per-page display pricing from the shop's paper catalogue.
  const a4Bw = findPaperPriceEntry(config, { paperSize: "A4", colorMode: "bw" });
  const a4Color = findPaperPriceEntry(config, { paperSize: "A4", colorMode: "color" });
  const firstPaperPrice = config.paper[0]?.price;

  const basePrintCostPerPage =
    a4Bw?.price ??
    (Number.isFinite(firstPaperPrice) ? firstPaperPrice : undefined) ??
    asNumber(topPricing.basePrintCostPerPage, Number.NaN);

  const colorSurcharge =
    a4Bw && a4Color ? Math.max(0, a4Color.price - a4Bw.price) : 0;

  const deliveryFee = asNumber(
    fulfillment.deliveryFee ?? topPricing.deliveryFee,
    0
  );

  return {
    basePrintCostPerPage:
      Number.isFinite(basePrintCostPerPage) && basePrintCostPerPage > 0
        ? basePrintCostPerPage
        : 1.5,
    colorSurchargePerPage: colorSurcharge,
    duplexSurchargePerPage: 0,
    deliveryFee,
    minimumOrderAmount: asNumber(
      fulfillment.minimumOrderAmount ?? topPricing.minimumOrderAmount,
      0
    ),
    currency: "INR",
  };
}

type RatingAggregate = { sum: number; count: number };

function aggregateRatings(
  reviewDocs: Array<{ data: () => ShopDocumentData }>
): Map<string, RatingAggregate> {
  const ratings = new Map<string, RatingAggregate>();

  for (const doc of reviewDocs) {
    const data = doc.data();
    const shopId = pickFirstString(data.shopId);
    const rating = asNumber(data.rating, 0);
    if (!shopId || rating <= 0) continue;

    const aggregate = ratings.get(shopId) ?? { sum: 0, count: 0 };
    aggregate.sum += rating;
    aggregate.count += 1;
    ratings.set(shopId, aggregate);
  }

  return ratings;
}

async function loadShopRatings(): Promise<Map<string, RatingAggregate>> {
  const db = getAdminDb();
  const snapshot = await db.collection(REVIEWS_COLLECTION).get();
  return aggregateRatings(snapshot.docs);
}

async function loadShopRating(shopId: string): Promise<Map<string, RatingAggregate>> {
  const db = getAdminDb();
  const snapshot = await db
    .collection(REVIEWS_COLLECTION)
    .where("shopId", "==", shopId)
    .get();
  return aggregateRatings(snapshot.docs);
}

function toShop(
  id: string,
  data: ShopDocumentData,
  config: ShopPricingConfig,
  ratings: Map<string, RatingAggregate> = new Map()
): PrintShopApi {
  const shopInfo = getMap(data, "shopInfo");
  const fulfillment = getMap(data, "fulfillment");
  const openingHours = getMap(data, "openingHours");
  const { address, locality } = formatAddress(data);

  const pricing = derivePricing(data, config);
  const supportsPickup = asBoolean(fulfillment.pickup);
  const supportsDelivery = asBoolean(fulfillment.delivery);

  const modes: PrintShopApi["fulfillment"] = [];
  if (supportsPickup) modes.push("pickup");
  if (supportsDelivery) modes.push("delivery");
  if (modes.length === 0) modes.push("pickup");

  const isOpen = isShopOpen(data);
  const name = pickFirstString(shopInfo.name, data.name, "Print Shop");

  const aggregate = ratings.get(id);
  const storedReviewCount = Math.max(
    0,
    Math.floor(asNumber(data.reviewCount ?? data.reviews, 0))
  );
  const reviewCount = aggregate?.count ?? storedReviewCount;
  const rating =
    aggregate && aggregate.count > 0
      ? aggregate.sum / aggregate.count
      : asNumber(data.rating, 0);

  const isApproved = isVerificationApproved(data);
  return {
    id,
    name,
    address,
    locality,
    contactPhone: pickFirstString(shopInfo.phone, shopInfo.landline, data.contactPhone),
    isActive: isApproved,
    open: isOpen,
    distance: pickFirstString(data.distance, "Nearby"),
    rating,
    reviews: reviewCount,
    reviewCount,
    openingHours: formatOpeningHours(openingHours) || asString(data.openingHours),
    fulfillment: modes,
    printCost: pricing.basePrintCostPerPage,
    pricing,
    notes: asString(data.notes),
    createdAt: asIsoDate(data.createdAt),
    updatedAt: asIsoDate(data.updatedAt),
  };
}

async function loadShop(
  shopId: string,
  data: ShopDocumentData,
  ratings?: Map<string, RatingAggregate>
): Promise<PrintShopApi> {
  const [config, resolvedRatings] = await Promise.all([
    getShopPricingConfig(shopId),
    ratings ? Promise.resolve(ratings) : loadShopRating(shopId),
  ]);
  return toShop(shopId, data, config, resolvedRatings);
}

export async function listActiveShops(): Promise<PrintShopApi[]> {
  const db = getAdminDb();
  const [snapshot, ratings] = await Promise.all([
    db.collection(SHOPS_COLLECTION).get(),
    loadShopRatings(),
  ]);

  const approvedDocs = snapshot.docs.filter((doc) =>
    isVerificationApproved((doc.data() ?? {}) as ShopDocumentData)
  );

  const shops = await Promise.all(
    approvedDocs.map(async (doc) =>
      loadShop(doc.id, (doc.data() ?? {}) as ShopDocumentData, ratings)
    )
  );

  return shops.sort((a, b) => {
    if (a.open !== b.open) return a.open ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export async function getShopById(shopId: string): Promise<PrintShopApi | null> {
  const db = getAdminDb();
  const snapshot = await db.collection(SHOPS_COLLECTION).doc(shopId).get();

  if (!snapshot.exists) {
    return null;
  }

  return loadShop(snapshot.id, (snapshot.data() ?? {}) as ShopDocumentData);
}


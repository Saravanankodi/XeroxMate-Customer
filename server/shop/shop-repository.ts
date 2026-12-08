import "server-only";

import { Timestamp } from "firebase-admin/firestore";

import { SHOPS_COLLECTION } from "@/server/order/order-types";
import { getAdminDb } from "@/server/firebase/admin";
import type { PrintShopApi, ShopPricing } from "@/types/shop";

type ShopDocumentData = Record<string, unknown>;

const PRICING_SUBCOLLECTION = "pricing";
const SERVICE_SUBCOLLECTIONS = ["service", "services"] as const;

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

function isShopActive(data: ShopDocumentData) {
  if (typeof data.isActive === "boolean") return data.isActive;
  if (typeof data.isActive === "string") return asBoolean(data.isActive);

  const profileStatus = pickFirstString(data.profilStatus, data.profileStatus).toLowerCase();
  const verificationStatus = pickFirstString(data.verificationStatus).toLowerCase();

  if (profileStatus || verificationStatus) {
    return profileStatus === "completed" && verificationStatus === "approved";
  }

  // Fallback for older schema.
  return false;
}

function deriveBasePrintCost(pricingDocs: ShopDocumentData[], serviceDocs: ShopDocumentData[]) {
  const candidates = [...pricingDocs, ...serviceDocs];

  const preferredKeys = [
    "basePrintCostPerPage",
    "blackAndWhiteSingleSide",
    "bwSingleSide",
    "bwSingle",
    "singleSidePrice",
    "singleSide",
    "pricePerPage",
    "printCostPerPage",
    "price",
    "amount",
  ];

  for (const doc of candidates) {
    for (const key of preferredKeys) {
      if (key in doc) {
        const value = asNumber(doc[key], Number.NaN);
        if (Number.isFinite(value) && value > 0) return value;
      }
    }
  }

  // Nested pricing map support.
  for (const doc of candidates) {
    const pricing = getMap(doc, "pricing");
    for (const key of preferredKeys) {
      if (key in pricing) {
        const value = asNumber(pricing[key], Number.NaN);
        if (Number.isFinite(value) && value > 0) return value;
      }
    }
  }

  return 1.5;
}

function derivePricing(
  data: ShopDocumentData,
  pricingDocs: ShopDocumentData[],
  serviceDocs: ShopDocumentData[]
): ShopPricing {
  const fulfillment = getMap(data, "fulfillment");
  const topPricing = getMap(data, "pricing");
  const pricingDoc = pricingDocs[0] ?? {};
  const serviceDoc = serviceDocs[0] ?? {};

  const basePrintCostPerPage =
    asNumber(topPricing.basePrintCostPerPage, Number.NaN) ||
    asNumber(pricingDoc.basePrintCostPerPage, Number.NaN) ||
    asNumber(pricingDoc.pricePerPage, Number.NaN) ||
    asNumber(pricingDoc.printCostPerPage, Number.NaN) ||
    asNumber(serviceDoc.basePrintCostPerPage, Number.NaN) ||
    deriveBasePrintCost(pricingDocs, serviceDocs);

  const deliveryFee = asNumber(
    fulfillment.deliveryFee ?? topPricing.deliveryFee ?? pricingDoc.deliveryFee ?? serviceDoc.deliveryFee,
    0
  );

  return {
    basePrintCostPerPage:
      Number.isFinite(basePrintCostPerPage) && basePrintCostPerPage > 0
        ? basePrintCostPerPage
        : 1.5,
    colorSurchargePerPage: asNumber(
      topPricing.colorSurchargePerPage ?? pricingDoc.colorSurchargePerPage ?? serviceDoc.colorSurchargePerPage,
      0
    ),
    duplexSurchargePerPage: asNumber(
      topPricing.duplexSurchargePerPage ?? pricingDoc.duplexSurchargePerPage ?? serviceDoc.duplexSurchargePerPage,
      0
    ),
    deliveryFee,
    minimumOrderAmount: asNumber(
      topPricing.minimumOrderAmount ?? pricingDoc.minimumOrderAmount ?? serviceDoc.minimumOrderAmount,
      0
    ),
    currency: "INR",
  };
}

async function getSubcollectionDocs(shopId: string, collectionName: string) {
  const db = getAdminDb();
  const snapshot = await db
    .collection(SHOPS_COLLECTION)
    .doc(shopId)
    .collection(collectionName)
    .get();
  return snapshot.docs.map((doc) => ({ id: doc.id, ...(doc.data() as ShopDocumentData) }));
}

async function getShopPricingAndServiceDocs(shopId: string) {
  const [pricingDocs, serviceDocsA, serviceDocsB] = await Promise.all([
    getSubcollectionDocs(shopId, PRICING_SUBCOLLECTION),
    getSubcollectionDocs(shopId, SERVICE_SUBCOLLECTIONS[0]),
    getSubcollectionDocs(shopId, SERVICE_SUBCOLLECTIONS[1]),
  ]);

  const serviceDocs = serviceDocsA.length > 0 ? serviceDocsA : serviceDocsB;
  return { pricingDocs, serviceDocs };
}

function toShop(
  id: string,
  data: ShopDocumentData,
  pricingDocs: ShopDocumentData[],
  serviceDocs: ShopDocumentData[]
): PrintShopApi {
  const shopInfo = getMap(data, "shopInfo");
  const fulfillment = getMap(data, "fulfillment");
  const openingHours = getMap(data, "openingHours");
  const { address, locality } = formatAddress(data);

  const pricing = derivePricing(data, pricingDocs, serviceDocs);
  const supportsPickup = asBoolean(fulfillment.pickup);
  const supportsDelivery = asBoolean(fulfillment.delivery);

  const modes: PrintShopApi["fulfillment"] = [];
  if (supportsPickup) modes.push("pickup");
  if (supportsDelivery) modes.push("delivery");
  if (modes.length === 0) modes.push("pickup");

  const isActive = isShopActive(data);
  const reviewCount = Math.max(0, Math.floor(asNumber(data.reviewCount ?? data.reviews, 0)));
  const name = pickFirstString(shopInfo.name, data.name, "Print Shop");

  return {
    id,
    name,
    address,
    locality,
    contactPhone: pickFirstString(shopInfo.phone, shopInfo.landline, data.contactPhone),
    isActive,
    open: isActive,
    distance: pickFirstString(data.distance, "Nearby"),
    rating: asNumber(data.rating, 0),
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

async function loadShop(shopId: string, data: ShopDocumentData): Promise<PrintShopApi> {
  const { pricingDocs, serviceDocs } = await getShopPricingAndServiceDocs(shopId);
  return toShop(shopId, data, pricingDocs, serviceDocs);
}

export async function listActiveShops(): Promise<PrintShopApi[]> {
  const db = getAdminDb();
  const snapshot = await db.collection(SHOPS_COLLECTION).get();

  const activeDocs = snapshot.docs.filter((doc) =>
    isShopActive((doc.data() ?? {}) as ShopDocumentData)
  );

  const shops = await Promise.all(
    activeDocs.map(async (doc) => loadShop(doc.id, (doc.data() ?? {}) as ShopDocumentData))
  );

  return shops.sort((a, b) => a.name.localeCompare(b.name));
}

export async function getShopById(shopId: string): Promise<PrintShopApi | null> {
  const db = getAdminDb();
  const snapshot = await db.collection(SHOPS_COLLECTION).doc(shopId).get();

  if (!snapshot.exists) {
    return null;
  }

  return loadShop(snapshot.id, (snapshot.data() ?? {}) as ShopDocumentData);
}


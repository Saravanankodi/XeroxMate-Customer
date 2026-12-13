import "server-only";

import { FieldValue, Timestamp, type DocumentData, type QueryDocumentSnapshot } from "firebase-admin/firestore";

import { getAdminDb } from "@/server/firebase/admin";
import {
  canCustomerCancelOrder,
  ORDER_DOCUMENTS_SUBCOLLECTION,
  ORDERS_COLLECTION,
  type OrderApi,
  type OrderDocument,
  type OrderDocumentApi,
  type OrderStatus,
} from "@/server/order/order-types";
import type {
  CanonicalRenderSource,
  DetectedPaperSize,
  Orientation,
  PageAnalysis,
  PagesPerSide,
  PaperSize,
  PrintSides,
  ServiceLine,
} from "@/server/printing/types";

const ORDER_IDEMPOTENCY_COLLECTION = "orderIdempotency";

type OrderDocData = Record<string, unknown>;

function asString(value: unknown) {
  return typeof value === "string" ? value : "";
}

function asNumber(value: unknown, fallback = 0) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asNullableString(value: unknown) {
  return typeof value === "string" ? value : null;
}

function asIsoDate(value: unknown) {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  return typeof value === "string" ? value : null;
}

function asStringArray(value: unknown) {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

function asIsoDateMap(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const result: Record<string, string | null> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    result[key] = asIsoDate(entry);
  }
  return result;
}

function toOrderApi(id: string, data: OrderDocData): OrderApi {
  const reviewRaw = data.review && typeof data.review === "object"
    ? (data.review as Record<string, unknown>)
    : null;

  return {
    id,
    orderCode: asString(data.orderCode),
    customerId: asString(data.customerId),
    customer: (data.customer as OrderApi["customer"]) ?? { uid: "", name: "", phone: "", email: "" },
    shopId: asString(data.shopId),
    shop: (data.shop as OrderApi["shop"]) ?? { shopId: "", name: "", address: "", contactPhone: "" },
    fulfillmentMode: (data.fulfillmentMode as OrderApi["fulfillmentMode"]) ?? "pickup",
    deliveryAddress: (data.deliveryAddress as OrderApi["deliveryAddress"]) ?? null,
    orderStatus: (data.orderStatus as OrderStatus) ?? "awaiting_acceptance",
    paymentStatus: (data.paymentStatus as OrderApi["paymentStatus"]) ?? "not_required",
    paymentMethod: (data.paymentMethod as OrderApi["paymentMethod"]) ?? "pay_at_shop",
    onlinePaymentPercent: asNumber(data.onlinePaymentPercent, 0),
    onlinePayableAmount: asNumber(data.onlinePayableAmount, 0),
    pricing: (data.pricing as OrderApi["pricing"]) ?? {
      printingCost: 0,
      deliveryFee: 0,
      wrapperFee: 0,
      discount: 0,
      platformFee: 0,
      totalAmount: 0,
      currency: "INR",
    },
    totalAmount: asNumber(data.totalAmount, 0),
    amountPaid: asNumber(data.amountPaid, 0),
    balanceDue: asNumber(data.balanceDue, 0),
    currency: "INR",
    pickupPin: asNullableString(data.pickupPin),
    pickupToken: asNullableString(data.pickupToken),
    customerNote: asString(data.customerNote),
    documentCount: asNumber(data.documentCount, 0),
    review: reviewRaw
      ? {
          rating: asNumber(reviewRaw.rating, 0),
          comment: asString(reviewRaw.comment),
          createdAt: asIsoDate(reviewRaw.createdAt),
        }
      : null,
    idempotencyKey: asString(data.idempotencyKey),
    latestPaymentId: asNullableString(data.latestPaymentId),
    fulfillmentStep:
      typeof data.fulfillmentStep === "number" && Number.isFinite(data.fulfillmentStep)
        ? data.fulfillmentStep
        : null,
    fulfillmentTimestamps: asIsoDateMap(data.fulfillmentTimestamps),
    createdAt: asIsoDate(data.createdAt),
    updatedAt: asIsoDate(data.updatedAt),
  };
}

function toServiceLines(value: unknown): ServiceLine[] {
  if (!Array.isArray(value)) return [];
  const lines: ServiceLine[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue;
    const line = entry as Record<string, unknown>;
    const variant = asString(line.variant);
    if (variant !== "binding" && variant !== "finishing") continue;
    lines.push({
      label: asString(line.label),
      variant,
      priceId: asString(line.priceId),
      version: asString(line.version),
      price: asNumber(line.price, 0),
      quantity: asNumber(line.quantity, 0),
      amount: asNumber(line.amount, 0),
    });
  }
  return lines;
}

function toAnalysisSnapshot(value: unknown): OrderDocumentApi["analysis"] {
  if (!value || typeof value !== "object") return null;
  const data = value as Record<string, unknown>;
  return {
    pageCount: asNumber(data.pageCount, 0),
    pages: Array.isArray(data.pages) ? (data.pages as PageAnalysis[]) : [],
    detectedPaperSizes: asStringArray(data.detectedPaperSizes) as DetectedPaperSize[],
    hasMixedSizes: data.hasMixedSizes === true,
    source: (asString(data.source) || "pdf") as CanonicalRenderSource,
    renderer: asString(data.renderer),
  };
}

function toPrintingSnapshot(value: unknown): OrderDocumentApi["printing"] {
  if (!value || typeof value !== "object") return null;
  const data = value as Record<string, unknown>;
  const pagesPerSide = asNumber(data.pagesPerSide, 1);
  if (![1, 2, 4, 8].includes(pagesPerSide)) return null;

  return {
    analysisId: asString(data.analysisId),
    pricingVersion: asString(data.pricingVersion),
    priceId: asString(data.priceId),
    totalPages: asNumber(data.totalPages, 0),
    pagesPerSide: pagesPerSide as PagesPerSide,
    sides: (asString(data.sides) === "double" ? "double" : "single") as PrintSides,
    paperSize: asString(data.paperSize) as PaperSize,
    orientation: (asString(data.orientation) === "landscape"
      ? "landscape"
      : "portrait") as Orientation,
    copies: asNumber(data.copies, 1),
    wastagePercent: asNumber(data.wastagePercent, 0),
    wastageSheets: asNumber(data.wastageSheets, 0),
    sheetsPerCopy: asNumber(data.sheetsPerCopy, 0),
    totalSheets: asNumber(data.totalSheets, 0),
    billableSheets: asNumber(data.billableSheets, 0),
    pricePerSheet: asNumber(data.pricePerSheet, 0),
    paperCost: asNumber(data.paperCost, 0),
    services: toServiceLines(data.services),
    totalCost: asNumber(data.totalCost, 0),
    currency: "INR",
    detectedPaperSizes: asStringArray(data.detectedPaperSizes) as DetectedPaperSize[],
    hasMixedSizes: data.hasMixedSizes === true,
  };
}

function toOrderDocumentApi(id: string, data: OrderDocData): OrderDocumentApi {
  return {
    id,
    orderId: asString(data.orderId),
    customerId: asString(data.customerId),
    fileName: asString(data.fileName),
    fileKey: asString(data.fileKey),
    fileType: asString(data.fileType),
    fileSize: asNumber(data.fileSize, 0),
    pageCount: typeof data.pageCount === "number" ? data.pageCount : null,
    settings: (data.settings as OrderDocumentApi["settings"]) ?? {
      paper: "A4 Paper",
      color: "Black & White",
      sides: "Single Side",
      binding: "None",
      layout: "1 Page / Sheet",
      finishing: "None",
      orientation: "Portrait",
      quantity: 1,
      pageRange: "All",
      instructions: "",
    },
    printCost: asNumber(data.printCost, 0),
    printing: toPrintingSnapshot(data.printing),
    analysis: toAnalysisSnapshot(data.analysis),
    createdAt: asIsoDate(data.createdAt),
    updatedAt: asIsoDate(data.updatedAt),
  };
}

export type OrderListCursor = {
  createdAtIso: string;
  id: string;
};

export function encodeOrderCursor(cursor: OrderListCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

export function decodeOrderCursor(cursor: string): OrderListCursor | null {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as Partial<OrderListCursor>;
    if (typeof parsed.createdAtIso !== "string" || typeof parsed.id !== "string") return null;
    const date = new Date(parsed.createdAtIso);
    if (Number.isNaN(date.getTime())) return null;
    return { createdAtIso: date.toISOString(), id: parsed.id };
  } catch {
    return null;
  }
}

export function getOrdersCollection() {
  return getAdminDb().collection(ORDERS_COLLECTION);
}

export function getOrderRef(orderId: string) {
  return getOrdersCollection().doc(orderId);
}

export function getOrderDocumentsCollection(orderId: string) {
  return getOrderRef(orderId).collection(ORDER_DOCUMENTS_SUBCOLLECTION);
}

export async function findOrderByIdempotencyKey(customerId: string, idempotencyKey: string) {
  const idemSnap = await getAdminDb()
    .collection(ORDER_IDEMPOTENCY_COLLECTION)
    .doc(idempotencyDocId(customerId, idempotencyKey))
    .get();
  if (!idemSnap.exists) return null;

  const data = idemSnap.data() as Record<string, unknown> | undefined;
  const orderId = typeof data?.orderId === "string" ? data.orderId : null;
  if (!orderId) return null;

  return getOrderByIdForCustomer(orderId, customerId);
}

export async function getOrderByIdForCustomer(orderId: string, customerId: string) {
  const snapshot = await getOrderRef(orderId).get();
  if (!snapshot.exists) return null;
  const data = (snapshot.data() ?? {}) as OrderDocData;
  if (asString(data.customerId) !== customerId) return null;
  return toOrderApi(snapshot.id, data);
}

export async function listOrderDocuments(orderId: string): Promise<OrderDocumentApi[]> {
  const snapshot = await getOrderDocumentsCollection(orderId).orderBy("createdAt", "asc").get();
  return snapshot.docs.map((doc) => toOrderDocumentApi(doc.id, doc.data() as OrderDocData));
}

export type ListOrdersResult = {
  orders: OrderApi[];
  nextCursor: string | null;
};

export async function listOrdersForCustomer(params: {
  customerId: string;
  limit: number;
  cursor?: string;
  status?: OrderStatus;
}): Promise<ListOrdersResult> {
  const { customerId, limit, cursor, status } = params;
  const query = getOrdersCollection().where("customerId", "==", customerId);

  // Sort/paginate in memory to avoid requiring a deployed Firestore composite index.
  const snapshot = await query.get();
  let orders = snapshot.docs
    .map((doc) => toOrderApi(doc.id, doc.data() as OrderDocData))
    .filter((order) => (status ? order.orderStatus === status : true))
    .sort((a, b) => {
      const aTime = a.createdAt ? Date.parse(a.createdAt) : 0;
      const bTime = b.createdAt ? Date.parse(b.createdAt) : 0;
      return bTime - aTime || b.id.localeCompare(a.id);
    });

  if (cursor) {
    const decoded = decodeOrderCursor(cursor);
    if (!decoded) {
      throw new Error("Invalid cursor.");
    }
    orders = orders.filter((order) => {
      const createdAt = order.createdAt ?? "";
      return (
        createdAt < decoded.createdAtIso ||
        (createdAt === decoded.createdAtIso && order.id < decoded.id)
      );
    });
  }

  const page = orders.slice(0, limit);
  let nextCursor: string | null = null;
  if (orders.length > limit) {
    const last = page[page.length - 1];
    if (last?.createdAt) {
      nextCursor = encodeOrderCursor({ createdAtIso: last.createdAt, id: last.id });
    }
  }

  return { orders: page, nextCursor };
}

function idempotencyDocId(customerId: string, idempotencyKey: string) {
  return `${customerId}__${idempotencyKey}`;
}

export async function createOrderWithDocumentsIdempotent(params: {
  customerId: string;
  idempotencyKey: string;
  orderId: string;
  order: Omit<OrderDocument, "createdAt" | "updatedAt"> & {
    createdAt: FieldValue;
    updatedAt: FieldValue;
  };
  documents: Array<{
    id: string;
    data: Omit<import("@/server/order/order-types").OrderDocumentDocument, "createdAt" | "updatedAt"> & {
      createdAt: FieldValue;
      updatedAt: FieldValue;
    };
  }>;
}): Promise<{ orderId: string; reused: boolean }> {
  const db = getAdminDb();
  const orderRef = getOrderRef(params.orderId);
  const idempotencyRef = db.collection(ORDER_IDEMPOTENCY_COLLECTION).doc(
    idempotencyDocId(params.customerId, params.idempotencyKey)
  );

  return db.runTransaction(async (tx) => {
    const [existingIdempotency, existingOrder] = await Promise.all([
      tx.get(idempotencyRef),
      tx.get(orderRef),
    ]);

    if (existingIdempotency.exists) {
      const data = existingIdempotency.data() as Record<string, unknown> | undefined;
      const existingOrderId = typeof data?.orderId === "string" ? data.orderId : null;
      if (existingOrderId) {
        return { orderId: existingOrderId, reused: true };
      }
    }

    if (existingOrder.exists) {
      throw new Error("ORDER_ALREADY_EXISTS");
    }

    tx.set(orderRef, params.order);
    for (const doc of params.documents) {
      tx.set(getOrderDocumentsCollection(params.orderId).doc(doc.id), doc.data);
    }
    tx.set(idempotencyRef, {
      customerId: params.customerId,
      idempotencyKey: params.idempotencyKey,
      orderId: params.orderId,
      createdAt: FieldValue.serverTimestamp(),
    });

    return { orderId: params.orderId, reused: false };
  });
}

export async function cancelOrderForCustomer(params: {
  orderId: string;
  customerId: string;
}): Promise<OrderApi | null> {
  const db = getAdminDb();
  const orderRef = getOrderRef(params.orderId);

  const result = await db.runTransaction(async (tx) => {
    const snapshot = await tx.get(orderRef);
    if (!snapshot.exists) return null;
    const data = (snapshot.data() ?? {}) as OrderDocData;
    if (asString(data.customerId) !== params.customerId) return null;

    const currentStatus = asString(data.orderStatus) as OrderStatus;
    if (!canCustomerCancelOrder(currentStatus)) {
      throw new Error("ORDER_NOT_CANCELLABLE");
    }

    tx.update(orderRef, {
      orderStatus: "cancelled",
      updatedAt: FieldValue.serverTimestamp(),
    });

    return { id: snapshot.id, data: { ...data, orderStatus: "cancelled" } };
  });

  if (!result) return null;
  return getOrderByIdForCustomer(params.orderId, params.customerId);
}

export function serverTimestamp() {
  return FieldValue.serverTimestamp();
}

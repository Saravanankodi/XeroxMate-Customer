import "server-only";

import { randomBytes, randomInt, randomUUID } from "node:crypto";

import { getCustomer } from "@/server/customer/customer-service";
import {
  cancelOrderForCustomer,
  createOrderWithDocumentsIdempotent,
  decodeOrderCursor,
  findOrderByIdempotencyKey,
  getOrderByIdForCustomer,
  listOrderDocuments,
  listOrdersForCustomer,
  serverTimestamp,
} from "@/server/order/order-repository";
import {
  type CreateOrderRequest,
  type OrderListQuery,
} from "@/server/order/order-validation";
import {
  canCustomerCancelOrder,
  getOnlinePayableAmount,
  type OrderApi,
  type OrderDocumentAnalysisSnapshot,
  type OrderDocumentApi,
  type OrderDocumentDocument,
  type OrderDocumentPrintingSnapshot,
  type OrderStatus,
  type PaymentMethod,
  type PaymentStatus,
} from "@/server/order/order-types";
import { isPrintingError } from "@/server/printing/errors";
import {
  calculateDocumentPrinting,
  type DocumentPrintingSnapshot,
} from "@/server/printing/print-estimator";
import { getShopById } from "@/server/shop/shop-repository";
import { assertObjectKeyOwnedByUser, verifyUploadedObject } from "@/server/storage/storage-service";
import type { PrintShopApi } from "@/types/shop";
import { type OrderAmountBreakdown, computeOrderAmounts } from "@/lib/pricing";

export class OrderServiceError extends Error {
  status: number;
  code: string;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function roundMoney(amount: number) {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

function formatOrderCode(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  const suffix = randomBytes(3).toString("hex").toUpperCase();
  return `XM-${y}${m}${d}-${suffix}`;
}

function generatePickupPin() {
  return String(randomInt(1000, 10000));
}

function generatePickupToken(orderCode: string) {
  return `${orderCode}-${randomBytes(2).toString("hex").toUpperCase()}`;
}

function generateOrderId() {
  return randomUUID();
}

function normalizeColorMode(color: string) {
  return color.trim().toLowerCase();
}

function isColorMode(color: string) {
  const normalized = normalizeColorMode(color);
  return normalized.includes("color") || normalized.includes("colour");
}

function isDuplexMode(sides: string) {
  const normalized = sides.trim().toLowerCase();
  return normalized.includes("double") || normalized.includes("duplex") || normalized.includes("both");
}

function pageCountForDocument(doc: CreateOrderRequest["documents"][number]) {
  // pageCount is the actual printable page count from upload/verification when known.
  // pageRange parsing is intentionally deferred; "All"/custom ranges currently rely on verified pageCount.
  if (doc.pageCount && doc.pageCount > 0) return doc.pageCount;
  throw new OrderServiceError(
    "PAGE_COUNT_REQUIRED",
    `Page count is required for "${doc.fileName}". Please re-upload the file so it can be verified.`,
    400
  );
}

function calculateDocumentPrintCost(
  doc: CreateOrderRequest["documents"][number],
  shop: PrintShopApi
) {
  const pages = pageCountForDocument(doc);
  const quantity = Math.max(1, doc.settings.quantity);
  const base = shop.pricing.basePrintCostPerPage;
  const colorSurcharge = isColorMode(doc.settings.color) ? shop.pricing.colorSurchargePerPage : 0;
  const duplexSurcharge = isDuplexMode(doc.settings.sides) ? shop.pricing.duplexSurchargePerPage : 0;
  const perPage = Math.max(0, base + colorSurcharge + duplexSurcharge);

  return {
    pages,
    quantity,
    printCost: roundMoney(perPage * pages * quantity),
  };
}

function toOrderPrintingSnapshot(
  snapshot: DocumentPrintingSnapshot
): OrderDocumentPrintingSnapshot {
  const { selection, calculation, pricing } = snapshot;
  return {
    analysisId: snapshot.analysisId,
    pricingVersion: pricing.version,
    priceId: pricing.priceId,
    totalPages: snapshot.totalPages,
    pagesPerSide: selection.pagesPerSide,
    sides: selection.sides,
    paperSize: selection.paperSize,
    orientation: selection.orientation,
    copies: selection.copies,
    wastagePercent: calculation.wastagePercent,
    wastageSheets: calculation.wastageSheets,
    sheetsPerCopy: calculation.sheetsPerCopy,
    totalSheets: calculation.totalSheets,
    billableSheets: calculation.billableSheets,
    pricePerSheet: pricing.pricePerSheet,
    paperCost: calculation.totalPaperCost,
    services: snapshot.services,
    totalCost: snapshot.totalCost,
    currency: "INR",
    detectedPaperSizes: snapshot.detectedPaperSizes,
    hasMixedSizes: snapshot.hasMixedSizes,
  };
}

function toOrderAnalysisSnapshot(
  snapshot: DocumentPrintingSnapshot
): OrderDocumentAnalysisSnapshot {
  return {
    pageCount: snapshot.totalPages,
    pages: snapshot.pages,
    detectedPaperSizes: snapshot.detectedPaperSizes,
    hasMixedSizes: snapshot.hasMixedSizes,
    source: snapshot.source,
    renderer: snapshot.renderer,
  };
}

type DocumentCost = {
  doc: CreateOrderRequest["documents"][number];
  pages: number;
  printCost: number;
  printing: OrderDocumentPrintingSnapshot | null;
  analysis: OrderDocumentAnalysisSnapshot | null;
};

async function calculateDocumentCost(params: {
  uid: string;
  doc: CreateOrderRequest["documents"][number];
  shop: PrintShopApi;
}): Promise<DocumentCost> {
  const { uid, doc, shop } = params;

  if (!doc.printing) {
    const legacy = calculateDocumentPrintCost(doc, shop);
    return {
      doc,
      pages: legacy.pages,
      printCost: legacy.printCost,
      printing: null,
      analysis: null,
    };
  }

  try {
    const snapshot = await calculateDocumentPrinting({
      uid,
      fileKey: doc.fileKey,
      fileName: doc.fileName,
      fileType: doc.fileType,
      fileSize: doc.fileSize,
      shopId: shop.id,
      color: doc.settings.color,
      binding: doc.settings.binding,
      finishing: doc.settings.finishing,
      selection: doc.printing,
    });

    return {
      doc,
      pages: snapshot.totalPages,
      printCost: snapshot.totalCost,
      printing: toOrderPrintingSnapshot(snapshot),
      analysis: toOrderAnalysisSnapshot(snapshot),
    };
  } catch (error) {
    if (isPrintingError(error)) {
      throw new OrderServiceError(error.code, error.message, error.status);
    }
    throw error;
  }
}

function getPaymentPolicy(paymentMethod: PaymentMethod, totalAmount: number): {
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
  amountPaid: number;
  balanceDue: number;
  latestPaymentId: null;
} {
  // Razorpay is intentionally not implemented in Phase 4.
  if (paymentMethod === "razorpay_full" || paymentMethod === "razorpay_advance") {
    return {
      orderStatus: "pending_payment",
      paymentStatus: "pending",
      amountPaid: 0,
      balanceDue: roundMoney(totalAmount),
      latestPaymentId: null,
    };
  }

  return {
    orderStatus: "awaiting_acceptance",
    paymentStatus: "not_required",
    amountPaid: 0,
    balanceDue: roundMoney(totalAmount),
    latestPaymentId: null,
  };
}

function validateShopForOrder(shop: PrintShopApi, input: CreateOrderRequest) {
  if (!shop.isActive) {
    throw new OrderServiceError("SHOP_UNAVAILABLE", "This print shop is not accepting orders right now.", 409);
  }

  if (input.fulfillmentMode === "pickup" && !shop.fulfillment.includes("pickup")) {
    throw new OrderServiceError("FULFILLMENT_NOT_SUPPORTED", "Pickup is not available for this shop.", 400);
  }

  if (input.fulfillmentMode === "delivery" && !shop.fulfillment.includes("delivery")) {
    throw new OrderServiceError("FULFILLMENT_NOT_SUPPORTED", "Delivery is not available for this shop.", 400);
  }
}

async function verifyOrderDocuments(uid: string, input: CreateOrderRequest) {
  const seenKeys = new Set<string>();

  for (const doc of input.documents) {
    assertObjectKeyOwnedByUser(doc.fileKey, uid);
    if (seenKeys.has(doc.fileKey)) {
      throw new OrderServiceError("DUPLICATE_DOCUMENT", "The same uploaded file was attached more than once.", 400);
    }
    seenKeys.add(doc.fileKey);

    try {
      await verifyUploadedObject({
        uid,
        fileKey: doc.fileKey,
        fileName: doc.fileName,
        fileType: doc.fileType,
        fileSize: doc.fileSize,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Uploaded file could not be verified.";
      throw new OrderServiceError("INVALID_UPLOAD", message, 400);
    }
  }
}

function buildOrderAddress(input: CreateOrderRequest) {
  if (input.fulfillmentMode !== "delivery") return null;
  const address = input.deliveryAddress;
  if (!address) return null;

  const line1 = address.line1.trim();
  const building = address.building.trim();
  const street = address.street.trim();

  return {
    name: address.name.trim(),
    contactNumber: address.contactNumber.trim(),
    label: address.label.trim() || "Delivery",
    building: building || line1 || "Address provided",
    street: street || line1 || address.area.trim() || "Address provided",
    area: address.area.trim() || "-",
    city: address.city.trim() || "-",
    pin: address.pin.trim() || "000000",
  };
}

export type CreateOrderResult = {
  order: OrderApi;
  reused: boolean;
};

type OrderPricingContext = {
  shop: PrintShopApi;
  customer: Awaited<ReturnType<typeof getCustomer>>;
  documentCosts: DocumentCost[];
  amounts: OrderAmountBreakdown;
};

/**
 * Load the shop/customer, verify uploads and compute authoritative per-document
 * costs and order amounts without persisting anything. Shared by order creation
 * and the pre-payment checkout quote so both use identical pricing.
 */
async function prepareOrderPricingContext(params: {
  uid: string;
  input: CreateOrderRequest;
}): Promise<OrderPricingContext> {
  const { uid, input } = params;

  const [shop, customer] = await Promise.all([
    getShopById(input.shopId),
    getCustomer(uid),
  ]);

  if (!shop) {
    throw new OrderServiceError("SHOP_NOT_FOUND", "Selected print shop was not found.", 404);
  }
  validateShopForOrder(shop, input);

  if (input.fulfillmentMode === "delivery" && !input.deliveryAddress) {
    throw new OrderServiceError("DELIVERY_ADDRESS_REQUIRED", "Delivery address is required.", 400);
  }

  await verifyOrderDocuments(uid, input);

  const documentCosts = await Promise.all(
    input.documents.map((doc) => calculateDocumentCost({ uid, doc, shop }))
  );

  const printingCost = roundMoney(documentCosts.reduce((sum, item) => sum + item.printCost, 0));
  const deliveryFee = input.fulfillmentMode === "delivery" ? roundMoney(shop.pricing.deliveryFee) : 0;
  const wrapperFee = 0;

  const amounts = computeOrderAmounts({ printingCost, deliveryFee, wrapperFee });

  if (shop.pricing.minimumOrderAmount > 0 && amounts.totalAmount < shop.pricing.minimumOrderAmount) {
    throw new OrderServiceError(
      "MINIMUM_ORDER_AMOUNT",
      `Minimum order amount for this shop is ₹${shop.pricing.minimumOrderAmount.toFixed(2)}.`,
      400
    );
  }

  return { shop, customer, documentCosts, amounts };
}

/** Authoritative order totals for a checkout, computed without writing to Firestore. */
export async function quoteOrderForCustomer(params: {
  uid: string;
  input: CreateOrderRequest;
}): Promise<OrderAmountBreakdown> {
  const { amounts } = await prepareOrderPricingContext(params);
  return amounts;
}

export async function createOrderForCustomer(params: {
  uid: string;
  userName?: string;
  userPhone?: string;
  userEmail?: string;
  input: CreateOrderRequest;
  /**
   * When an online payment has already been captured, the caller supplies the
   * settled payment policy so the order is created directly as paid.
   */
  paymentOverride?: {
    orderStatus: OrderStatus;
    paymentStatus: PaymentStatus;
    amountPaid: number;
    balanceDue: number;
  };
}): Promise<CreateOrderResult> {
  const { uid, input } = params;

  const existing = await findOrderByIdempotencyKey(uid, input.idempotencyKey);
  if (existing) {
    return { order: existing, reused: true };
  }

  const { shop, customer, documentCosts, amounts } = await prepareOrderPricingContext({
    uid,
    input,
  });

  const { printingCost, deliveryFee, wrapperFee, discount, platformFee, totalAmount } = amounts;

  const paymentPolicy = params.paymentOverride
    ? { ...params.paymentOverride, latestPaymentId: null as null }
    : getPaymentPolicy(input.paymentMethod, totalAmount);
  const onlinePayment = getOnlinePayableAmount(input.paymentMethod, totalAmount);
  const orderId = generateOrderId();
  const orderCode = formatOrderCode();
  const pickupPin = input.fulfillmentMode === "pickup" ? generatePickupPin() : null;
  const pickupToken = input.fulfillmentMode === "pickup" ? generatePickupToken(orderCode) : null;

  const customerSnapshot = {
    uid,
    name: (customer?.name || params.userName || "").trim(),
    phone: (customer?.phone || params.userPhone || "").trim(),
    email: (customer?.email || params.userEmail || "").trim(),
  };

  const order = {
    orderCode,
    customerId: uid,
    customer: customerSnapshot,
    shopId: shop.id,
    shop: {
      shopId: shop.id,
      name: shop.name,
      address: shop.address,
      contactPhone: shop.contactPhone,
    },
    fulfillmentMode: input.fulfillmentMode,
    deliveryAddress: buildOrderAddress(input),
    orderStatus: paymentPolicy.orderStatus,
    paymentStatus: paymentPolicy.paymentStatus,
    paymentMethod: input.paymentMethod,
    onlinePaymentPercent: onlinePayment.percent,
    onlinePayableAmount: onlinePayment.amount,
    pricing: {
      printingCost,
      deliveryFee,
      wrapperFee,
      discount,
      platformFee,
      totalAmount,
      currency: "INR" as const,
    },
    totalAmount,
    amountPaid: paymentPolicy.amountPaid,
    balanceDue: paymentPolicy.balanceDue,
    currency: "INR" as const,
    pickupPin,
    pickupToken,
    customerNote: input.customerNote.trim(),
    documentCount: input.documents.length,
    review: null,
    idempotencyKey: input.idempotencyKey,
    latestPaymentId: paymentPolicy.latestPaymentId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const documents = documentCosts.map(({ doc, printCost, pages, printing, analysis }) => ({
    id: randomUUID(),
    data: {
      orderId,
      customerId: uid,
      fileName: doc.fileName,
      fileKey: doc.fileKey,
      fileType: doc.fileType,
      fileSize: doc.fileSize,
      pageCount: pages,
      settings: doc.settings,
      printCost,
      printing,
      analysis,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    } satisfies Omit<OrderDocumentDocument, "createdAt" | "updatedAt"> & {
      createdAt: ReturnType<typeof serverTimestamp>;
      updatedAt: ReturnType<typeof serverTimestamp>;
    },
  }));

  let result: { orderId: string; reused: boolean };
  try {
    result = await createOrderWithDocumentsIdempotent({
      customerId: uid,
      idempotencyKey: input.idempotencyKey,
      orderId,
      order,
      documents,
    });
  } catch (error) {
    if (error instanceof Error && error.message === "ORDER_ALREADY_EXISTS") {
      const raced = await findOrderByIdempotencyKey(uid, input.idempotencyKey);
      if (raced) return { order: raced, reused: true };
      throw new OrderServiceError("ORDER_CREATE_CONFLICT", "Order could not be created. Please retry.", 409);
    }
    throw error;
  }

  const created = await getOrderByIdForCustomer(result.orderId, uid);
  if (created) return { order: created, reused: result.reused };

  const raced = await findOrderByIdempotencyKey(uid, input.idempotencyKey);
  if (raced) return { order: raced, reused: true };

  throw new OrderServiceError("ORDER_CREATE_FAILED", "Order was created but could not be loaded.", 500);
}

export async function listMyOrders(params: {
  uid: string;
  query: OrderListQuery;
}): Promise<{ orders: OrderApi[]; nextCursor: string | null }> {
  if (params.query.cursor) {
    const decoded = decodeOrderCursor(params.query.cursor);
    if (!decoded) {
      throw new OrderServiceError("INVALID_CURSOR", "Invalid pagination cursor.", 400);
    }
  }

  return listOrdersForCustomer({
    customerId: params.uid,
    limit: params.query.limit,
    cursor: params.query.cursor,
    status: params.query.status,
  });
}

export async function getMyOrderDetail(params: {
  uid: string;
  orderId: string;
}): Promise<{ order: OrderApi; documents: OrderDocumentApi[] } | null> {
  const order = await getOrderByIdForCustomer(params.orderId, params.uid);
  if (!order) return null;
  const documents = await listOrderDocuments(params.orderId);
  return { order, documents };
}

export async function cancelMyOrder(params: {
  uid: string;
  orderId: string;
}): Promise<OrderApi> {
  const existing = await getOrderByIdForCustomer(params.orderId, params.uid);
  if (!existing) {
    throw new OrderServiceError("ORDER_NOT_FOUND", "Order not found.", 404);
  }

  if (!canCustomerCancelOrder(existing.orderStatus)) {
    throw new OrderServiceError(
      "ORDER_NOT_CANCELLABLE",
      "This order can no longer be cancelled.",
      409
    );
  }

  try {
    const cancelled = await cancelOrderForCustomer({ orderId: params.orderId, customerId: params.uid });
    if (!cancelled) {
      throw new OrderServiceError("ORDER_NOT_FOUND", "Order not found.", 404);
    }
    return cancelled;
  } catch (error) {
    if (error instanceof Error && error.message === "ORDER_NOT_CANCELLABLE") {
      throw new OrderServiceError("ORDER_NOT_CANCELLABLE", "This order can no longer be cancelled.", 409);
    }
    throw error;
  }
}

export function toPublicOrder(order: OrderApi) {
  return order;
}

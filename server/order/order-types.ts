import type { Timestamp } from "firebase-admin/firestore";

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

/**
 * Firestore collection layout (Phase 1 design; only `customer` exists today).
 *
 * customer/{uid}                         (EXISTING - do not rename/change semantics)
 *   - Customer profile owned by authenticated user.
 * customer/{uid}/address/{addressId}    (EXISTING)
 *   - Saved delivery/contact addresses.
 * customer/{uid}/notification/{notificationId} (EXISTING)
 *   - User notifications; client may only mark read.
 *
 * shops/{shopId}
 *   - Public/storefront print shop record managed by admins/staff (server only).
 *   - Used for shop listing, pricing, availability, and order snapshots.
 *
 * orders/{orderId}
 *   - Customer order header. Created/updated only by trusted server code.
 *   - Contains customer/shop snapshots needed for history display.
 *
 * orders/{orderId}/documents/{documentId}
 *   - Uploaded/verified print documents attached to an order.
 *   - Stores R2 object reference metadata only; never file bytes.
 *
 * payments/{paymentId}
 *   - Payment attempt/record (Razorpay or counter/cash record). Server-only writes.
 *   - Supports multiple attempts and partial payments per order.
 *
 * webhookEvents/{eventId}
 *   - Idempotency/audit record for processed provider webhooks.
 *   - eventId is the provider event id (or deterministic hash) used as doc id.
 */

export const CUSTOMER_COLLECTION = "customer" as const;
export const CUSTOMER_ADDRESS_SUBCOLLECTION = "address" as const;
export const CUSTOMER_NOTIFICATION_SUBCOLLECTION = "notification" as const;

export const SHOPS_COLLECTION = "shops" as const;
export const ORDERS_COLLECTION = "orders" as const;
export const ORDER_DOCUMENTS_SUBCOLLECTION = "documents" as const;
export const PAYMENTS_COLLECTION = "payments" as const;
export const WEBHOOK_EVENTS_COLLECTION = "webhookEvents" as const;

export type IsoDateString = string;

/** Firestore Timestamp on stored docs; Admin SDK FieldValue.serverTimestamp() on writes. */
export type FirestoreTimestamp = Timestamp;

export type FirestoreDateField = FirestoreTimestamp | null;
export type ApiDateField = IsoDateString | null;

/**
 * Timestamps
 * - Firestore: `createdAt`/`updatedAt`/`processedAt` stored as Firestore Timestamp.
 * - Writes: use `FieldValue.serverTimestamp()` from trusted server code.
 * - API/frontend: convert Timestamp to ISO 8601 string (`Timestamp.toDate().toISOString()`).
 * - Never accept client-supplied timestamps for authoritative fields.
 */

export const ORDER_STATUSES = [
  "pending_payment",
  "awaiting_acceptance",
  "accepted",
  "processing",
  "ready_for_pickup",
  "out_for_delivery",
  "completed",
  "cancelled",
  "payment_failed",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = [
  "not_required",
  "pending",
  "authorized",
  "captured",
  "partially_paid",
  "failed",
  "refunded",
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const FULFILLMENT_MODES = ["pickup", "delivery"] as const;
export type FulfillmentMode = (typeof FULFILLMENT_MODES)[number];

export const PAYMENT_METHODS = [
  "pay_at_shop",
  "cash_on_delivery",
  "razorpay_full",
  "razorpay_advance",
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_GATEWAYS = ["razorpay", "counter"] as const;
export type PaymentGateway = (typeof PAYMENT_GATEWAYS)[number];

/**
 * Share of the order total collected online (Razorpay) for each payment method.
 * - razorpay_full: 100% collected upfront
 * - razorpay_advance: 50% collected upfront, remaining balance at pickup/delivery
 * - pay_at_shop / cash_on_delivery: 0% online, collected offline at handover
 */
export const ONLINE_PAYMENT_PERCENT: Record<PaymentMethod, number> = {
  razorpay_full: 100,
  razorpay_advance: 50,
  pay_at_shop: 0,
  cash_on_delivery: 0,
};

/** Amount that must be collected online via the gateway for a given total. */
export function getOnlinePayableAmount(paymentMethod: PaymentMethod, totalAmount: number): {
  percent: number;
  amount: number;
} {
  const percent = ONLINE_PAYMENT_PERCENT[paymentMethod] ?? 0;
  const amount = Math.round((((totalAmount * percent) / 100) + Number.EPSILON) * 100) / 100;
  return { percent, amount };
}

export const PAYMENT_RECORD_STATUSES = [
  "created",
  "pending",
  "authorized",
  "captured",
  "failed",
  "refunded",
] as const;
export type PaymentRecordStatus = (typeof PAYMENT_RECORD_STATUSES)[number];

/**
 * Valid order status transitions (server-enforced).
 * Key = current status, value = allowed next statuses.
 * Any transition not listed is rejected.
 */
export const ORDER_STATUS_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending_payment: ["awaiting_acceptance", "payment_failed", "cancelled"],
  awaiting_acceptance: ["accepted", "processing", "cancelled"],
  accepted: ["processing", "cancelled"],
  processing: ["ready_for_pickup", "out_for_delivery", "completed", "cancelled"],
  ready_for_pickup: ["completed", "cancelled"],
  out_for_delivery: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
  payment_failed: ["pending_payment", "cancelled"],
};

export function canTransitionOrderStatus(
  from: OrderStatus,
  to: OrderStatus
): boolean {
  return ORDER_STATUS_TRANSITIONS[from].includes(to);
}

/** Customer-initiated cancellation is only allowed before fulfillment work is finalized. */
export const CUSTOMER_CANCELLABLE_ORDER_STATUSES = [
  "pending_payment",
  "awaiting_acceptance",
  "payment_failed",
] as const satisfies readonly OrderStatus[];

export function canCustomerCancelOrder(status: OrderStatus): boolean {
  return (CUSTOMER_CANCELLABLE_ORDER_STATUSES as readonly string[]).includes(status);
}

/**
 * Valid aggregate payment status transitions (server-enforced on order/payment reconciliation).
 * `not_required` is terminal for counter-only orders unless a manual refund record is modeled later.
 */
export const PAYMENT_STATUS_TRANSITIONS: Record<PaymentStatus, readonly PaymentStatus[]> = {
  not_required: [],
  pending: ["authorized", "captured", "partially_paid", "failed"],
  authorized: ["captured", "partially_paid", "failed", "refunded"],
  captured: ["refunded"],
  partially_paid: ["captured", "partially_paid", "failed", "refunded"],
  failed: ["pending"],
  refunded: [],
};

export function canTransitionPaymentStatus(
  from: PaymentStatus,
  to: PaymentStatus
): boolean {
  return PAYMENT_STATUS_TRANSITIONS[from].includes(to);
}

export type MoneyAmount = {
  /** Integer minor units are preferred for gateway math; INR rupees stored as number with 2dp max. */
  amount: number;
  currency: "INR";
};

export type ShopPricing = {
  /** Base print cost per page in INR rupees. */
  basePrintCostPerPage: number;
  /** Additional per-page cost for color prints in INR rupees. */
  colorSurchargePerPage: number;
  /** Duplex discount/surcharge per page in INR rupees (negative for discount, 0 default). */
  duplexSurchargePerPage: number;
  /** Delivery fee in INR rupees when delivery is selected. */
  deliveryFee: number;
  /** Minimum order amount in INR rupees. */
  minimumOrderAmount: number;
  currency: "INR";
};

export type ShopDocument = {
  /** Display name shown to customers. */
  name: string;
  /** Full pickup/service address. */
  address: string;
  /** Area/locality for list display and search. */
  locality: string;
  /** Public contact phone number. */
  contactPhone: string;
  /** Whether shop is currently accepting orders. */
  isActive: boolean;
  /** Whether shop supports pickup. */
  supportsPickup: boolean;
  /** Whether shop supports delivery. */
  supportsDelivery: boolean;
  /** Average rating shown in UI (0-5). */
  rating: number;
  /** Number of ratings/reviews. */
  reviewCount: number;
  /** Human-readable opening hours. */
  openingHours: string;
  /** Server-trusted pricing used for order totals. */
  pricing: ShopPricing;
  /** Optional operator/service notes shown to customers. */
  notes: string;
  createdAt: FirestoreDateField;
  updatedAt: FirestoreDateField;
};

export type ShopApi = Omit<ShopDocument, "createdAt" | "updatedAt"> & {
  id: string;
  createdAt: ApiDateField;
  updatedAt: ApiDateField;
};

export type OrderAddressSnapshot = {
  /** Recipient/customer name for delivery/pickup contact. */
  name: string;
  /** Contact number (10-digit Indian mobile, normalized). */
  contactNumber: string;
  /** Address label (Home/Hostel/etc), optional for pickup. */
  label: string;
  building: string;
  street: string;
  area: string;
  city: string;
  pin: string;
};

export type OrderCustomerSnapshot = {
  /** Firebase Auth UID; authoritative owner id. */
  uid: string;
  /** Display name at time of order. */
  name: string;
  /** Contact phone at time of order. */
  phone: string;
  /** Email at time of order, if available. */
  email: string;
};

export type OrderShopSnapshot = {
  /** Shop document id. */
  shopId: string;
  /** Shop name at time of order. */
  name: string;
  /** Shop address at time of order. */
  address: string;
  /** Shop contact phone at time of order. */
  contactPhone: string;
};

export type DocumentPrintSettings = {
  /** Paper size/name (e.g. A4 Paper). */
  paper: string;
  /** Color mode (e.g. Black & White / Colour). */
  color: string;
  /** Sides mode (single/double). */
  sides: string;
  /** Binding option. */
  binding: string;
  /** Pages-per-sheet layout. */
  layout: string;
  /** Finishing/lamination option. */
  finishing: string;
  /** Portrait/Landscape. */
  orientation: string;
  /** Number of copies/sets. */
  quantity: number;
  /** Requested page range string ("All" or ranges). */
  pageRange: string;
  /** Customer instructions for operator. */
  instructions: string;
};

export type OrderPricing = {
  /** Sum of per-document print costs before fees in INR rupees. */
  printingCost: number;
  /** Delivery fee applied in INR rupees. */
  deliveryFee: number;
  /** Wrapper/packaging fee in INR rupees. */
  wrapperFee: number;
  /** Discount/subsidy amount in INR rupees. */
  discount: number;
  /** Platform/convenience fee in INR rupees. */
  platformFee: number;
  /** Final payable total in INR rupees (server-calculated). */
  totalAmount: number;
  currency: "INR";
};

/**
 * Immutable paper-based printing snapshot captured on an order document.
 * Historical orders keep the pricing version so later price changes do not
 * rewrite what the customer was charged.
 */
export type OrderDocumentPrintingSnapshot = {
  /** Analysis id used to derive the authoritative page count. */
  analysisId: string;
  /** Paper pricing version active at order time. */
  pricingVersion: string;
  /** Paper price document id active at order time. */
  priceId: string;
  /** Authoritative page count from the rendered PDF. */
  totalPages: number;
  pagesPerSide: PagesPerSide;
  sides: PrintSides;
  /** Output paper size selected by the customer. */
  paperSize: PaperSize;
  orientation: Orientation;
  copies: number;
  wastagePercent: number;
  wastageSheets: number;
  sheetsPerCopy: number;
  totalSheets: number;
  billableSheets: number;
  /** Paper price per sheet in INR rupees at order time. */
  pricePerSheet: number;
  /** Total paper cost for this document in INR rupees at order time. */
  paperCost: number;
  /** Binding/finishing line items charged at order time. */
  services: ServiceLine[];
  /** Paper cost + services for this document in INR rupees at order time. */
  totalCost: number;
  currency: "INR";
  /** Detected source page sizes, for operator reference. */
  detectedPaperSizes: DetectedPaperSize[];
  hasMixedSizes: boolean;
};

/**
 * Immutable snapshot of the rendered-document analysis captured on an order
 * document so operator/shop views keep a stable page breakdown.
 */
export type OrderDocumentAnalysisSnapshot = {
  pageCount: number;
  pages: PageAnalysis[];
  detectedPaperSizes: DetectedPaperSize[];
  hasMixedSizes: boolean;
  source: CanonicalRenderSource;
  renderer: string;
};

export type OrderDocumentDocument = {
  /** Parent order id (denormalized for safety checks). */
  orderId: string;
  /** Owning customer uid (denormalized for ownership checks). */
  customerId: string;
  /** Original client file name (sanitized for display). */
  fileName: string;
  /** R2 object key; must be under the owning customer's prefix. */
  fileKey: string;
  /** MIME type verified at upload completion. */
  fileType: string;
  /** File size in bytes verified at upload completion. */
  fileSize: number;
  /** Page count when reliably known; null otherwise. */
  pageCount: number | null;
  /** Print settings snapshot for this document. */
  settings: DocumentPrintSettings;
  /** Server-computed print cost for this document in INR rupees. */
  printCost: number;
  /** Paper-based printing snapshot when the customer chose paper pricing. */
  printing: OrderDocumentPrintingSnapshot | null;
  /** Rendered-document analysis snapshot (page breakdown, detected sizes). */
  analysis: OrderDocumentAnalysisSnapshot | null;
  createdAt: FirestoreDateField;
  updatedAt: FirestoreDateField;
};

export type OrderDocumentApi = Omit<OrderDocumentDocument, "createdAt" | "updatedAt"> & {
  id: string;
  createdAt: ApiDateField;
  updatedAt: ApiDateField;
};

export type OrderReview = {
  /** Star rating 1-5. */
  rating: number;
  /** Optional review comment. */
  comment: string;
  createdAt: FirestoreDateField;
};

export type OrderDocument = {
  /** Human-friendly order code shown to customer/shop. */
  orderCode: string;
  /** Owning customer uid (authoritative access control field). */
  customerId: string;
  /** Immutable customer snapshot for order history. */
  customer: OrderCustomerSnapshot;
  /** Shop id for querying/filtering. */
  shopId: string;
  /** Immutable shop snapshot for order history. */
  shop: OrderShopSnapshot;
  /** Pickup or delivery. */
  fulfillmentMode: FulfillmentMode;
  /** Delivery address snapshot when fulfillmentMode is delivery; null for pickup. */
  deliveryAddress: OrderAddressSnapshot | null;
  /** Current fulfillment/order status. */
  orderStatus: OrderStatus;
  /** Aggregate payment status. */
  paymentStatus: PaymentStatus;
  /** Requested payment method. */
  paymentMethod: PaymentMethod;
  /** Percentage of totalAmount collected online via the gateway (0/50/100). */
  onlinePaymentPercent: number;
  /** Amount collected online via the gateway at checkout, in INR rupees. 0 for offline methods. */
  onlinePayableAmount: number;
  /** Server-calculated pricing breakdown. */
  pricing: OrderPricing;
  /** Total amount in INR rupees (duplicated for query/display convenience). */
  totalAmount: number;
  /** Amount successfully captured in INR rupees. */
  amountPaid: number;
  /** Remaining amount due in INR rupees. */
  balanceDue: number;
  currency: "INR";
  /** Secure pickup PIN/pass code for counter verification; null when not applicable. */
  pickupPin: string | null;
  /** Optional pickup token/QR payload identifier. */
  pickupToken: string | null;
  /** Customer note for operator. */
  customerNote: string;
  /** Number of attached documents. */
  documentCount: number;
  /** Optional review submitted by customer after completion. */
  review: OrderReview | null;
  /** Idempotency key used by create-order endpoint to prevent duplicates. */
  idempotencyKey: string;
  /** Latest payment record id, if any. */
  latestPaymentId: string | null;
  /**
   * Shop-side fulfillment progress (0–5), written by the shop app via
   * dot-paths. Optional because the customer app may read partial documents.
   */
  fulfillmentStep?: number | null;
  /** Shop-side per-stage timestamps keyed "0".."4". */
  fulfillmentTimestamps?: Record<string, FirestoreDateField> | null;
  createdAt: FirestoreDateField;
  updatedAt: FirestoreDateField;
};

export type OrderApi = Omit<
  OrderDocument,
  "createdAt" | "updatedAt" | "review" | "fulfillmentTimestamps"
> & {
  id: string;
  createdAt: ApiDateField;
  updatedAt: ApiDateField;
  fulfillmentTimestamps?: Record<string, ApiDateField> | null;
  review:
    | (Omit<NonNullable<OrderDocument["review"]>, "createdAt"> & {
        createdAt: ApiDateField;
      })
    | null;
  documents?: OrderDocumentApi[];
};

export type PaymentDocument = {
  /** Related order id. */
  orderId: string;
  /** Owning customer uid. */
  customerId: string;
  /** Payment gateway/provider. */
  gateway: PaymentGateway;
  /** Gateway order id (Razorpay order id) when applicable. */
  razorpayOrderId: string | null;
  /** Gateway payment id (Razorpay payment id) when applicable. */
  razorpayPaymentId: string | null;
  /** Gateway signature for audit/debug (never trust as sole verification log). */
  razorpaySignature: string | null;
  /** Amount in INR rupees represented by this payment record. */
  amount: number;
  /** Amount in minor units sent to gateway (paise for INR). */
  amountMinor: number;
  currency: "INR";
  /** Payment record status. */
  status: PaymentRecordStatus;
  /** Whether this attempt is advance/partial. */
  isAdvance: boolean;
  /** Optional failure reason/code from gateway or server validation. */
  failureReason: string | null;
  /** Raw gateway method label when known (upi/card/netbanking/cash). */
  method: string | null;
  /** Webhook/event ids that affected this record, for audit. */
  processedEventIds: string[];
  createdAt: FirestoreDateField;
  updatedAt: FirestoreDateField;
};

export type PaymentApi = Omit<PaymentDocument, "createdAt" | "updatedAt"> & {
  id: string;
  createdAt: ApiDateField;
  updatedAt: ApiDateField;
};

export type WebhookEventDocument = {
  /** Provider name, e.g. razorpay. */
  provider: "razorpay";
  /** Provider event type, e.g. payment.captured. */
  eventType: string;
  /** Provider event id used for idempotency. */
  eventId: string;
  /** Related order id when resolved. */
  orderId: string | null;
  /** Related payment id when resolved. */
  paymentId: string | null;
  /** Processing status for observability/retries. */
  status: "received" | "processed" | "ignored" | "failed";
  /** Error message when processing failed. */
  error: string | null;
  /** Raw payload hash or metadata reference (no secrets). */
  payloadFingerprint: string | null;
  /** When event was received. */
  receivedAt: FirestoreDateField;
  /** When event processing completed/failed. */
  processedAt: FirestoreDateField;
};

export type WebhookEventApi = Omit<
  WebhookEventDocument,
  "receivedAt" | "processedAt"
> & {
  id: string;
  receivedAt: ApiDateField;
  processedAt: ApiDateField;
};

// Collection constant
export const REVIEWS_COLLECTION = "reviews" as const;

// Review Firestore document
export type ReviewDocument = {
  orderId: string;
  customerId: string;
  shopId: string;
  rating: number;
  comment: string;
  createdAt: FirestoreDateField;
};

// Review API response
export type ReviewApi = Omit<ReviewDocument, "createdAt"> & {
  id: string;
  createdAt: ApiDateField;
};
import type {
  OrderApi,
  OrderDocumentApi,
  PaymentMethod,
} from "@/server/order/order-types";
import type { PrintOrder } from "@/types/order";

export type ApiOrder = OrderApi;
export type ApiOrderDocument = OrderDocumentApi;

export class OrdersApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  razorpay_full: "Paid Full (UPI)",
  razorpay_advance: "50% Advance (UPI)",
  pay_at_shop: "Pay at Shop",
  cash_on_delivery: "Cash on Delivery",
};

export function paymentMethodLabel(method: string): string {
  return PAYMENT_METHOD_LABELS[method as PaymentMethod] ?? method.replaceAll("_", " ");
}

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  not_required: "Pay at Counter",
  pending: "Payment Pending",
  authorized: "Payment Authorized",
  captured: "Paid",
  paid: "Paid",
  partial: "Partially Paid",
  partially_paid: "Partially Paid",
  failed: "Payment Failed",
  refunded: "Refunded",
};

export function paymentStatusLabel(status: string, balanceDue: number): string {
  const normalized = (status ?? "").toLowerCase();
  if (normalized === "refunded") return "Refunded";
  if (normalized === "partial" || normalized === "partially_paid") return "Partially Paid";
  if (normalized === "failed") return "Payment Failed";
  if (normalized === "captured" || normalized === "paid" || balanceDue <= 0) return "Paid";
  return PAYMENT_STATUS_LABELS[normalized] ?? status.replaceAll("_", " ");
}

function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .map((word) => word[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

/** Convert a Firestore-backed API order into the shape used by the orders UI. */
export function mapApiOrderToPrintOrder(order: OrderApi): PrintOrder {
  return {
    id: order.id,
    orderCode: order.orderCode || undefined,
    status: order.orderStatus,
    submittedAt: order.createdAt ?? new Date().toISOString(),
    shopName: order.shop.name || "Print Shop",
    shopInitials: initials(order.shop.name || "Print Shop"),
    shopAddress: order.shop.address || undefined,
    rating: (order.shop as { rating?: number }).rating ?? 5,
    location: order.deliveryAddress?.area || order.shop.address || "",
    total: order.totalAmount,
    balanceDue: order.balanceDue,
    paymentMethod: paymentMethodLabel(order.paymentMethod),
    pickupPin: order.pickupPin ?? undefined,
    pickupToken: order.pickupToken ?? undefined,
    documentPages: order.documentCount,
    documentCost: order.pricing?.printingCost,
    deliveryFee: order.pricing?.deliveryFee,
    wrapperFee: order.pricing?.wrapperFee,
    fulfillment: order.fulfillmentMode,
  };
}

export type MyOrdersPage = {
  orders: OrderApi[];
  nextCursor: string | null;
};

export async function fetchMyOrders(params?: {
  limit?: number;
  status?: string;
  cursor?: string;
  signal?: AbortSignal;
}): Promise<MyOrdersPage> {
  const search = new URLSearchParams();
  search.set("limit", String(params?.limit ?? 50));
  if (params?.status) search.set("status", params.status);
  if (params?.cursor) search.set("cursor", params.cursor);

  const response = await fetch(`/api/orders/my-orders?${search.toString()}`, {
    cache: "no-store",
    signal: params?.signal,
  });
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new OrdersApiError(data.error || "Unable to load orders.", response.status);
  }

  return {
    orders: (data.orders ?? []) as OrderApi[],
    nextCursor: typeof data.nextCursor === "string" ? data.nextCursor : null,
  };
}

/**
 * Load every page of the customer's orders (capped) so client-side tab counts
 * and filters are not limited to just the newest page.
 */
export async function fetchAllMyOrders(params?: {
  pageSize?: number;
  maxPages?: number;
  signal?: AbortSignal;
}): Promise<OrderApi[]> {
  const pageSize = params?.pageSize ?? 50;
  const maxPages = params?.maxPages ?? 6;
  const all: OrderApi[] = [];
  let cursor: string | undefined;

  for (let page = 0; page < maxPages; page += 1) {
    const result = await fetchMyOrders({ limit: pageSize, cursor, signal: params?.signal });
    all.push(...result.orders);
    if (!result.nextCursor) break;
    cursor = result.nextCursor;
  }

  return all;
}

export async function fetchOrderDetail(
  orderId: string
): Promise<{ order: OrderApi; documents: OrderDocumentApi[] }> {
  const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}`, {
    cache: "no-store",
  });
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new OrdersApiError(data.error || "Unable to load order.", response.status);
  }

  return {
    order: data.order as OrderApi,
    documents: (data.documents ?? []) as OrderDocumentApi[],
  };
}

export async function cancelOrderApi(orderId: string): Promise<OrderApi> {
  const response = await fetch(
    `/api/orders/${encodeURIComponent(orderId)}/cancel`,
    { method: "POST" }
  );
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new OrdersApiError(data.error || "Unable to cancel order.", response.status);
  }

  return data.order as OrderApi;
}

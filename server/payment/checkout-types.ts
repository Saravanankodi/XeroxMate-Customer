import type { CreateOrderRequest } from "@/server/order/order-validation";
import type { ApiDateField, FirestoreDateField } from "@/server/order/order-types";

export const CHECKOUTS_COLLECTION = "checkouts" as const;

export const CHECKOUT_STATUSES = ["created", "completed", "failed"] as const;
export type CheckoutStatus = (typeof CHECKOUT_STATUSES)[number];

export type CheckoutMode = "full" | "advance";

export type CheckoutCustomerSnapshot = {
  name: string;
  phone: string;
  email: string;
};

/**
 * A checkout session holds the order payload captured before payment so the
 * order can be created only once Razorpay confirms the customer paid.
 */
export type CheckoutDocument = {
  customerId: string;
  customer: CheckoutCustomerSnapshot;
  idempotencyKey: string;
  orderInput: CreateOrderRequest;
  mode: CheckoutMode;
  razorpayOrderId: string;
  /** Amount actually charged online (rupees). */
  amount: number;
  /** Amount actually charged online (paise). */
  amountMinor: number;
  /** Authoritative order total computed before payment (rupees). */
  orderTotal: number;
  currency: "INR";
  isAdvance: boolean;
  status: CheckoutStatus;
  orderId: string | null;
  paymentId: string | null;
  razorpayPaymentId: string | null;
  failureReason: string | null;
  createdAt: FirestoreDateField;
  updatedAt: FirestoreDateField;
};

export type CheckoutApi = Omit<CheckoutDocument, "createdAt" | "updatedAt"> & {
  id: string;
  createdAt: ApiDateField;
  updatedAt: ApiDateField;
};

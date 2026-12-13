import "server-only";

import { FieldValue, Timestamp } from "firebase-admin/firestore";

import { getAdminDb } from "@/server/firebase/admin";
import type { CreateOrderRequest } from "@/server/order/order-validation";
import {
  CHECKOUTS_COLLECTION,
  type CheckoutApi,
  type CheckoutCustomerSnapshot,
  type CheckoutMode,
  type CheckoutStatus,
} from "@/server/payment/checkout-types";

type CheckoutDocData = Record<string, unknown>;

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

function asCustomer(value: unknown): CheckoutCustomerSnapshot {
  const data = (value ?? {}) as Record<string, unknown>;
  return {
    name: asString(data.name),
    phone: asString(data.phone),
    email: asString(data.email),
  };
}

function toCheckoutApi(id: string, data: CheckoutDocData): CheckoutApi {
  return {
    id,
    customerId: asString(data.customerId),
    customer: asCustomer(data.customer),
    idempotencyKey: asString(data.idempotencyKey),
    orderInput: data.orderInput as CreateOrderRequest,
    mode: (data.mode as CheckoutMode) ?? "full",
    razorpayOrderId: asString(data.razorpayOrderId),
    amount: asNumber(data.amount),
    amountMinor: asNumber(data.amountMinor),
    orderTotal: asNumber(data.orderTotal),
    currency: "INR",
    isAdvance: Boolean(data.isAdvance),
    status: (data.status as CheckoutStatus) ?? "created",
    orderId: asNullableString(data.orderId),
    paymentId: asNullableString(data.paymentId),
    razorpayPaymentId: asNullableString(data.razorpayPaymentId),
    failureReason: asNullableString(data.failureReason),
    createdAt: asIsoDate(data.createdAt),
    updatedAt: asIsoDate(data.updatedAt),
  };
}

export function getCheckoutsCollection() {
  return getAdminDb().collection(CHECKOUTS_COLLECTION);
}

export function getCheckoutRef(checkoutId: string) {
  return getCheckoutsCollection().doc(checkoutId);
}

export async function createCheckout(params: {
  checkoutId: string;
  customerId: string;
  customer: CheckoutCustomerSnapshot;
  idempotencyKey: string;
  orderInput: CreateOrderRequest;
  mode: CheckoutMode;
  razorpayOrderId: string;
  amount: number;
  amountMinor: number;
  orderTotal: number;
  currency: "INR";
  isAdvance: boolean;
  status: CheckoutStatus;
}): Promise<CheckoutApi> {
  const checkoutRef = getCheckoutRef(params.checkoutId);

  const checkoutData = {
    customerId: params.customerId,
    customer: params.customer,
    idempotencyKey: params.idempotencyKey,
    orderInput: params.orderInput,
    mode: params.mode,
    razorpayOrderId: params.razorpayOrderId,
    amount: params.amount,
    amountMinor: params.amountMinor,
    orderTotal: params.orderTotal,
    currency: params.currency,
    isAdvance: params.isAdvance,
    status: params.status,
    orderId: null,
    paymentId: null,
    razorpayPaymentId: null,
    failureReason: null,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  };

  await checkoutRef.set(checkoutData);

  const snapshot = await checkoutRef.get();
  return toCheckoutApi(snapshot.id, snapshot.data() as CheckoutDocData);
}

export async function getCheckoutById(checkoutId: string): Promise<CheckoutApi | null> {
  if (!checkoutId) return null;
  const snapshot = await getCheckoutRef(checkoutId).get();
  if (!snapshot.exists) return null;
  return toCheckoutApi(snapshot.id, snapshot.data() as CheckoutDocData);
}

export async function findCheckoutByRazorpayOrderId(
  razorpayOrderId: string
): Promise<CheckoutApi | null> {
  if (!razorpayOrderId) return null;
  const snapshot = await getCheckoutsCollection()
    .where("razorpayOrderId", "==", razorpayOrderId)
    .limit(1)
    .get();

  const doc = snapshot.docs[0];
  if (!doc) return null;
  return toCheckoutApi(doc.id, doc.data() as CheckoutDocData);
}

export async function updateCheckout(
  checkoutId: string,
  updates: Partial<{
    status: CheckoutStatus;
    orderId: string | null;
    paymentId: string | null;
    razorpayPaymentId: string | null;
    failureReason: string | null;
  }>
): Promise<CheckoutApi | null> {
  const checkoutRef = getCheckoutRef(checkoutId);
  const snapshot = await checkoutRef.get();
  if (!snapshot.exists) return null;

  const updateData: Record<string, unknown> = {
    updatedAt: FieldValue.serverTimestamp(),
  };

  if (updates.status !== undefined) updateData.status = updates.status;
  if (updates.orderId !== undefined) updateData.orderId = updates.orderId;
  if (updates.paymentId !== undefined) updateData.paymentId = updates.paymentId;
  if (updates.razorpayPaymentId !== undefined) updateData.razorpayPaymentId = updates.razorpayPaymentId;
  if (updates.failureReason !== undefined) updateData.failureReason = updates.failureReason;

  await checkoutRef.update(updateData);

  const updated = await checkoutRef.get();
  return toCheckoutApi(updated.id, updated.data() as CheckoutDocData);
}

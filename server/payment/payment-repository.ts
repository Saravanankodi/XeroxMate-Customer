import "server-only";

import { FieldValue, Timestamp, type DocumentData, type QueryDocumentSnapshot } from "firebase-admin/firestore";

import { getAdminDb } from "@/server/firebase/admin";
import {
  PAYMENTS_COLLECTION,
  WEBHOOK_EVENTS_COLLECTION,
  type PaymentApi,
  type PaymentDocument,
  type PaymentGateway,
  type PaymentRecordStatus,
  type WebhookEventApi,
  type WebhookEventDocument,
} from "@/server/order/order-types";

type PaymentDocData = Record<string, unknown>;
type WebhookDocData = Record<string, unknown>;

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

function toPaymentApi(id: string, data: PaymentDocData): PaymentApi {
  return {
    id,
    orderId: asString(data.orderId),
    customerId: asString(data.customerId),
    gateway: (data.gateway as PaymentGateway) ?? "razorpay",
    razorpayOrderId: asNullableString(data.razorpayOrderId),
    razorpayPaymentId: asNullableString(data.razorpayPaymentId),
    razorpaySignature: asNullableString(data.razorpaySignature),
    amount: asNumber(data.amount, 0),
    amountMinor: asNumber(data.amountMinor, 0),
    currency: "INR",
    status: (data.status as PaymentRecordStatus) ?? "created",
    isAdvance: Boolean(data.isAdvance),
    failureReason: asNullableString(data.failureReason),
    method: asNullableString(data.method),
    processedEventIds: asStringArray(data.processedEventIds),
    createdAt: asIsoDate(data.createdAt),
    updatedAt: asIsoDate(data.updatedAt),
  };
}

function toWebhookEventApi(id: string, data: WebhookDocData): WebhookEventApi {
  return {
    id,
    provider: "razorpay",
    eventType: asString(data.eventType),
    eventId: asString(data.eventId),
    orderId: asNullableString(data.orderId),
    paymentId: asNullableString(data.paymentId),
    status: (data.status as WebhookEventDocument["status"]) ?? "received",
    error: asNullableString(data.error),
    payloadFingerprint: asNullableString(data.payloadFingerprint),
    receivedAt: asIsoDate(data.receivedAt),
    processedAt: asIsoDate(data.processedAt),
  };
}

export function getPaymentsCollection() {
  return getAdminDb().collection(PAYMENTS_COLLECTION);
}

export function getPaymentRef(paymentId: string) {
  return getPaymentsCollection().doc(paymentId);
}

export function getWebhookEventsCollection() {
  return getAdminDb().collection(WEBHOOK_EVENTS_COLLECTION);
}

export function getWebhookEventRef(eventId: string) {
  return getWebhookEventsCollection().doc(eventId);
}

export async function findPaymentByRazorpayOrderId(razorpayOrderId: string) {
  const snapshot = await getPaymentsCollection()
    .where("razorpayOrderId", "==", razorpayOrderId)
    .limit(1)
    .get();

  const doc = snapshot.docs[0];
  if (!doc) return null;
  return toPaymentApi(doc.id, doc.data() as PaymentDocData);
}

export async function findPaymentByRazorpayPaymentId(razorpayPaymentId: string) {
  const snapshot = await getPaymentsCollection()
    .where("razorpayPaymentId", "==", razorpayPaymentId)
    .limit(1)
    .get();

  const doc = snapshot.docs[0];
  if (!doc) return null;
  return toPaymentApi(doc.id, doc.data() as PaymentDocData);
}

export async function getPaymentById(paymentId: string): Promise<PaymentApi | null> {
  if (!paymentId) return null;
  const snapshot = await getPaymentRef(paymentId).get();
  if (!snapshot.exists) return null;
  return toPaymentApi(snapshot.id, snapshot.data() as PaymentDocData);
}

export async function findPaymentsForOrder(orderId: string): Promise<PaymentApi[]> {
  const snapshot = await getPaymentsCollection()
    .where("orderId", "==", orderId)
    .get();

  return snapshot.docs
    .map((doc) => toPaymentApi(doc.id, doc.data() as PaymentDocData))
    .sort((a, b) => {
      const aTime = a.createdAt ? Date.parse(a.createdAt) : 0;
      const bTime = b.createdAt ? Date.parse(b.createdAt) : 0;
      return bTime - aTime;
    });
}

export async function createPaymentRecord(params: {
  paymentId: string;
  orderId: string;
  customerId: string;
  gateway: PaymentGateway;
  razorpayOrderId: string | null;
  amount: number;
  amountMinor: number;
  currency: "INR";
  status: PaymentRecordStatus;
  isAdvance: boolean;
  failureReason: string | null;
  method: string | null;
  razorpayPaymentId?: string | null;
  razorpaySignature?: string | null;
}): Promise<PaymentApi> {
  const paymentRef = getPaymentRef(params.paymentId);

  const paymentData = {
    orderId: params.orderId,
    customerId: params.customerId,
    gateway: params.gateway,
    razorpayOrderId: params.razorpayOrderId,
    razorpayPaymentId: params.razorpayPaymentId ?? null,
    razorpaySignature: params.razorpaySignature ?? null,
    amount: params.amount,
    amountMinor: params.amountMinor,
    currency: params.currency,
    status: params.status,
    isAdvance: params.isAdvance,
    failureReason: params.failureReason,
    method: params.method,
    processedEventIds: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  await paymentRef.set(paymentData);

  const snapshot = await paymentRef.get();
  return toPaymentApi(snapshot.id, snapshot.data() as PaymentDocData);
}

export async function updatePaymentRecord(
  paymentId: string,
  updates: Partial<{
    razorpayPaymentId: string | null;
    razorpaySignature: string | null;
    status: PaymentRecordStatus;
    failureReason: string | null;
    method: string | null;
    processedEventIds: string[];
  }>
): Promise<PaymentApi | null> {
  const paymentRef = getPaymentRef(paymentId);
  const snapshot = await paymentRef.get();

  if (!snapshot.exists) return null;

  const updateData: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (updates.razorpayPaymentId !== undefined) updateData.razorpayPaymentId = updates.razorpayPaymentId;
  if (updates.razorpaySignature !== undefined) updateData.razorpaySignature = updates.razorpaySignature;
  if (updates.status !== undefined) updateData.status = updates.status;
  if (updates.failureReason !== undefined) updateData.failureReason = updates.failureReason;
  if (updates.method !== undefined) updateData.method = updates.method;
  if (updates.processedEventIds !== undefined) updateData.processedEventIds = updates.processedEventIds;

  await paymentRef.update(updateData);

  const updated = await paymentRef.get();
  return toPaymentApi(updated.id, updated.data() as PaymentDocData);
}

export async function appendProcessedEventId(paymentId: string, eventId: string): Promise<void> {
  const paymentRef = getPaymentRef(paymentId);
  await paymentRef.update({
    processedEventIds: FieldValue.arrayUnion(eventId),
    updatedAt: serverTimestamp(),
  });
}

export async function findWebhookEventById(eventId: string): Promise<WebhookEventApi | null> {
  const snapshot = await getWebhookEventRef(eventId).get();
  if (!snapshot.exists) return null;
  return toWebhookEventApi(snapshot.id, snapshot.data() as WebhookDocData);
}

export async function createWebhookEvent(params: {
  eventId: string;
  eventType: string;
  orderId: string | null;
  paymentId: string | null;
  payloadFingerprint: string | null;
}): Promise<WebhookEventApi> {
  const eventRef = getWebhookEventRef(params.eventId);

  const eventData = {
    provider: "razorpay",
    eventType: params.eventType,
    eventId: params.eventId,
    orderId: params.orderId,
    paymentId: params.paymentId,
    status: "received",
    error: null,
    payloadFingerprint: params.payloadFingerprint,
    receivedAt: serverTimestamp(),
    processedAt: serverTimestamp(),
  };

  await eventRef.set(eventData);

  const snapshot = await eventRef.get();
  return toWebhookEventApi(snapshot.id, snapshot.data() as WebhookDocData);
}

export async function updateWebhookEvent(
  eventId: string,
  updates: Partial<{
    status: WebhookEventDocument["status"];
    error: string | null;
    orderId: string | null;
    paymentId: string | null;
    processedAt: ReturnType<typeof serverTimestamp>;
  }>
): Promise<void> {
  const eventRef = getWebhookEventRef(eventId);
  const updateData: Record<string, unknown> = {};

  if (updates.status !== undefined) updateData.status = updates.status;
  if (updates.error !== undefined) updateData.error = updates.error;
  if (updates.orderId !== undefined) updateData.orderId = updates.orderId;
  if (updates.paymentId !== undefined) updateData.paymentId = updates.paymentId;
  if (updates.processedAt !== undefined) updateData.processedAt = updates.processedAt;

  await eventRef.update(updateData);
}

export function serverTimestamp() {
  return FieldValue.serverTimestamp();
}
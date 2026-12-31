import "server-only";

import { FieldValue, Timestamp } from "firebase-admin/firestore";

import { getAdminDb } from "@/server/firebase/admin";
import {
  CUSTOMER_COLLECTION,
  CUSTOMER_NOTIFICATION_SUBCOLLECTION,
} from "@/server/order/order-types";
import type {
  CustomerNotificationApi,
  CustomerNotificationDocument,
} from "@/server/notification/notification-types";

function asString(value: unknown) {
  return typeof value === "string" ? value : "";
}

function asNullableString(value: unknown) {
  return typeof value === "string" ? value : null;
}

function asBoolean(value: unknown) {
  return value === true;
}

function asIsoDate(value: unknown) {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  return typeof value === "string" ? value : null;
}

function toNotificationApi(id: string, data: Record<string, unknown>): CustomerNotificationApi {
  return {
    id,
    type: asString(data.type) || "general",
    title: asString(data.title),
    message: asString(data.message),
    orderId: asNullableString(data.orderId),
    orderCode: asNullableString(data.orderCode),
    deepLink: asNullableString(data.deepLink),
    read: asBoolean(data.read),
    createdAt: asIsoDate(data.createdAt),
  };
}

function notificationsRef(uid: string) {
  return getAdminDb()
    .collection(CUSTOMER_COLLECTION)
    .doc(uid)
    .collection(CUSTOMER_NOTIFICATION_SUBCOLLECTION);
}

export async function createCustomerNotification(params: {
  uid: string;
  notificationId?: string;
  type: string;
  title: string;
  message: string;
  orderId?: string | null;
  orderCode?: string | null;
  deepLink?: string | null;
}) {
  const ref = params.notificationId
    ? notificationsRef(params.uid).doc(params.notificationId)
    : notificationsRef(params.uid).doc();

  const payload: CustomerNotificationDocument = {
    type: params.type,
    title: params.title,
    message: params.message,
    orderId: params.orderId ?? null,
    orderCode: params.orderCode ?? null,
    deepLink: params.deepLink ?? null,
    read: false,
    createdAt: FieldValue.serverTimestamp(),
  };

  if (params.notificationId) {
    // Idempotent create: do nothing if the deterministic notification already exists.
    const existing = await ref.get();
    if (existing.exists) return { id: ref.id, created: false as const };
    await ref.create(payload);
    return { id: ref.id, created: true as const };
  }

  await ref.set(payload);
  return { id: ref.id, created: true as const };
}

export async function listCustomerNotifications(params: {
  uid: string;
  limit?: number;
}): Promise<{ notifications: CustomerNotificationApi[]; unreadCount: number }> {
  const limit = Math.min(Math.max(params.limit ?? 30, 1), 100);
  const snapshot = await notificationsRef(params.uid)
    .orderBy("createdAt", "desc")
    .limit(limit)
    .get();

  const notifications = snapshot.docs.map((doc) =>
    toNotificationApi(doc.id, (doc.data() ?? {}) as Record<string, unknown>)
  );
  const unreadCount = notifications.filter((n) => !n.read).length;

  return { notifications, unreadCount };
}

export async function markCustomerNotificationRead(uid: string, notificationId: string) {
  const ref = notificationsRef(uid).doc(notificationId);
  const snapshot = await ref.get();
  if (!snapshot.exists) return false;
  await ref.update({ read: true });
  return true;
}

export async function markAllCustomerNotificationsRead(uid: string) {
  const db = getAdminDb();
  const snapshot = await notificationsRef(uid).where("read", "==", false).limit(200).get();
  if (snapshot.empty) return 0;

  const batch = db.batch();
  for (const doc of snapshot.docs) {
    batch.update(doc.ref, { read: true });
  }
  await batch.commit();
  return snapshot.size;
}

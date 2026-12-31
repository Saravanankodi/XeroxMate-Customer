import "server-only";

import { FieldValue, Timestamp } from "firebase-admin/firestore";

import { toTenDigitPhone } from "@/lib/phone";
import { getAdminDb } from "@/server/firebase/admin";
import type {
  Customer,
  CustomerAddress,
  CustomerAddressInput,
  CustomerNotification,
} from "@/types/customer";

const CUSTOMER_COLLECTION = "customer";
const ADDRESS_SUBCOLLECTION = "address";
const NOTIFICATION_SUBCOLLECTION = "notification";

type CustomerSeed = {
  name?: string;
  phone?: string;
  email?: string;
};

type CustomerProfilePatch = {
  name?: string;
  phone?: string;
  upi?: string;
};

function asString(value: unknown) {
  return typeof value === "string" ? value : "";
}

function asBoolean(value: unknown) {
  return value === true;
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

function toCustomer(id: string, data: Record<string, unknown>): Customer {
  return {
    id,
    name: asString(data.name),
    phone: toTenDigitPhone(data.phone),
    email: asString(data.email),
    upi: asString(data.upi),
    createdAt: asIsoDate(data.createdAt),
    updatedAt: asIsoDate(data.updatedAt),
  };
}

function toAddress(
  id: string,
  data: Record<string, unknown>
): CustomerAddress {
  return {
    id,
    label: asString(data.label),
    name: asString(data.name),
    contactNumber: asString(data.contactNumber),
    building: asString(data.building),
    street: asString(data.street),
    area: asString(data.area),
    city: asString(data.city),
    pin: asString(data.pin),
    isDefault: asBoolean(data.isDefault),
    createdAt: asIsoDate(data.createdAt),
    updatedAt: asIsoDate(data.updatedAt),
  };
}

function toNotification(
  id: string,
  data: Record<string, unknown>
): CustomerNotification {
  return {
    id,
    type: asString(data.type) || undefined,
    title: asString(data.title),
    message: asString(data.message),
    orderId: typeof data.orderId === "string" ? data.orderId : null,
    orderCode: typeof data.orderCode === "string" ? data.orderCode : null,
    deepLink: typeof data.deepLink === "string" ? data.deepLink : null,
    read: asBoolean(data.read),
    createdAt: asIsoDate(data.createdAt),
  };
}

function normalizeAddresses(addresses: CustomerAddressInput[]) {
  let defaultFound = false;
  const normalized = addresses.map((address) => {
    const isDefault = address.isDefault && !defaultFound;

    if (isDefault) {
      defaultFound = true;
    }

    return { ...address, isDefault };
  });

  if (!defaultFound && normalized.length > 0) {
    normalized[0] = { ...normalized[0], isDefault: true };
  }

  return normalized;
}

async function createWelcomeNotification(uid: string) {
  const db = getAdminDb();

  await db
    .collection(CUSTOMER_COLLECTION)
    .doc(uid)
    .collection(NOTIFICATION_SUBCOLLECTION)
    .add({
      title: "Welcome to XeroxMate",
      message:
        "Your account is ready. Upload a document to place your first print order.",
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });
}

export async function ensureCustomer(uid: string, seed: CustomerSeed) {
  const db = getAdminDb();
  const customerRef = db.collection(CUSTOMER_COLLECTION).doc(uid);
  const seedName = seed.name?.trim() ?? "";
  const seedPhone = toTenDigitPhone(seed.phone);
  const seedEmail = seed.email?.trim() ?? "";

  const created = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(customerRef);

    if (!snapshot.exists) {
      transaction.set(customerRef, {
        name: seedName,
        phone: seedPhone,
        email: seedEmail,
        upi: "",
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      return true;
    }

    const data = snapshot.data() ?? {};
    const patch: Record<string, unknown> = {};

    if (!asString(data.name) && seedName) {
      patch.name = seedName;
    }

    if (!asString(data.phone) && seedPhone) {
      patch.phone = seedPhone;
    }

    if (!asString(data.email) && seedEmail) {
      patch.email = seedEmail;
    }

    if (Object.keys(patch).length > 0) {
      patch.updatedAt = FieldValue.serverTimestamp();
      transaction.update(customerRef, patch);
    }

    return false;
  });

  if (created) {
    await createWelcomeNotification(uid);
  }
}

export async function getCustomer(uid: string) {
  const db = getAdminDb();
  const snapshot = await db
    .collection(CUSTOMER_COLLECTION)
    .doc(uid)
    .get();

  if (!snapshot.exists) {
    return null;
  }

  return toCustomer(snapshot.id, snapshot.data() ?? {});
}

export async function getAddresses(uid: string) {
  const db = getAdminDb();
  const snapshot = await db
    .collection(CUSTOMER_COLLECTION)
    .doc(uid)
    .collection(ADDRESS_SUBCOLLECTION)
    .orderBy("createdAt", "asc")
    .get();

  return snapshot.docs.map((doc) => toAddress(doc.id, doc.data()));
}

export async function getCustomerData(uid: string, seed: CustomerSeed = {}) {
  await ensureCustomer(uid, seed);

  const [customer, addresses] = await Promise.all([
    getCustomer(uid),
    getAddresses(uid),
  ]);

  if (!customer) {
    throw new Error("Customer profile could not be loaded.");
  }

  return { customer, addresses };
}

export async function updateCustomerProfile(
  uid: string,
  patch: CustomerProfilePatch
) {
  const db = getAdminDb();
  const customerRef = db.collection(CUSTOMER_COLLECTION).doc(uid);

  await customerRef.update({
    ...patch,
    updatedAt: FieldValue.serverTimestamp(),
  });

  const customer = await getCustomer(uid);

  if (!customer) {
    throw new Error("Customer profile could not be updated.");
  }

  return customer;
}

export async function saveAddresses(
  uid: string,
  addresses: CustomerAddressInput[]
) {
  const db = getAdminDb();
  const customerRef = db.collection(CUSTOMER_COLLECTION).doc(uid);
  const addressesRef = customerRef.collection(ADDRESS_SUBCOLLECTION);
  const normalized = normalizeAddresses(addresses);

  const existingSnapshot = await addressesRef.get();
  const existingIds = new Set(existingSnapshot.docs.map((doc) => doc.id));
  const nextIds = new Set(normalized.map((address) => address.id));
  const batch = db.batch();

  for (const address of normalized) {
    const addressRef = addressesRef.doc(address.id);
    const existingDoc = existingSnapshot.docs.find(
      (doc) => doc.id === address.id
    );

    batch.set(addressRef, {
      label: address.label,
      name: address.name,
      contactNumber: address.contactNumber,
      building: address.building,
      street: address.street,
      area: address.area,
      city: address.city,
      pin: address.pin,
      isDefault: address.isDefault,
      createdAt:
        existingDoc?.data().createdAt ?? FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  for (const existingId of existingIds) {
    if (!nextIds.has(existingId)) {
      batch.delete(addressesRef.doc(existingId));
    }
  }

  await batch.commit();
  await customerRef.update({ updatedAt: FieldValue.serverTimestamp() });

  return getAddresses(uid);
}

export async function listNotifications(uid: string) {
  const db = getAdminDb();
  const snapshot = await db
    .collection(CUSTOMER_COLLECTION)
    .doc(uid)
    .collection(NOTIFICATION_SUBCOLLECTION)
    .orderBy("createdAt", "desc")
    .limit(20)
    .get();

  return snapshot.docs.map((doc) => toNotification(doc.id, doc.data()));
}

export async function markNotificationRead(uid: string, notificationId: string) {
  const db = getAdminDb();

  await db
    .collection(CUSTOMER_COLLECTION)
    .doc(uid)
    .collection(NOTIFICATION_SUBCOLLECTION)
    .doc(notificationId)
    .update({
      read: true,
    });
}

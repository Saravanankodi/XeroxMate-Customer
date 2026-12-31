import "server-only";

import { randomUUID } from "node:crypto";
import { createHash } from "node:crypto";

import { FieldValue } from "firebase-admin/firestore";

import { getAdminDb } from "@/server/firebase/admin";
import { getOrderById, getOrderByIdForCustomer } from "@/server/order/order-repository";
import {
  type OrderApi,
  type PaymentStatus,
  canTransitionPaymentStatus,
  getOnlinePayableAmount,
} from "@/server/order/order-types";
import {
  buildOrderWrite,
  prepareOrderPricingContext,
} from "@/server/order/order-service";
import {
  appendProcessedEventId,
  createPaymentRecord,
  createWebhookEvent,
  findPaymentByRazorpayOrderId,
  findWebhookEventById,
  getPaymentById,
  updatePaymentRecord,
  updateWebhookEvent,
  getPaymentRef,
} from "@/server/payment/payment-repository";
import { reconcileOrderPayment } from "@/server/payment/payment-reconcile";
import { notifyOrderPlaced, notifyPaymentFailed, notifyPaymentReceived, notifyPaymentRefunded } from "@/server/notification/order-notifications";
import {
  createRazorpayOrder,
  fetchRazorpayOrder,
  fetchRazorpayPayment,
  verifyRazorpaySignature,
  verifyRazorpayWebhookSignature,
} from "@/server/payment/razorpay-client";
import type { CreateOrderRequest } from "@/server/order/order-validation";

export class PaymentServiceError extends Error {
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

function fromMinorUnits(minor: number): number {
  return minor / 100;
}

export type PaymentAmounts = {
  totalAmount: number;
  amountToPay: number;
  amountMinor: number;
  isAdvance: boolean;
};

export function calculatePaymentAmountsFromInput(
  paymentMethod: CreateOrderRequest["paymentMethod"],
  totalAmount: number,
  balanceDue: number,
) {
  const online = getOnlinePayableAmount(paymentMethod, totalAmount);

  if (online.percent <= 0) {
    throw new PaymentServiceError(
      "INVALID_PAYMENT_METHOD",
      `Online payment not available for payment method: ${paymentMethod}`,
      400
    );
  }

  const target = online.amount > 0 ? online.amount : 0;
  const remaining = balanceDue > 0 ? balanceDue : target;
  const amountToPay = roundMoney(Math.min(target, remaining));

  if (amountToPay <= 0) {
    throw new PaymentServiceError("NOTHING_TO_PAY", "No amount due for payment.", 400);
  }

  return {
    totalAmount,
    amountToPay,
    amountMinor: Math.round(amountToPay * 100),
    isAdvance: online.percent < 100,
  };
}

export function calculatePaymentAmounts(
  order: OrderApi,
  mode: "full" | "advance"
): PaymentAmounts {
  void mode; // stored payment method decides the share
  return calculatePaymentAmountsFromInput(order.paymentMethod, order.totalAmount, order.balanceDue > 0 ? order.balanceDue : order.onlinePayableAmount);
}

export async function createRazorpayOrderForCheckout(params: {
  uid: string;
  input: CreateOrderRequest;
  mode: "full" | "advance";
}): Promise<{
  razorpayOrderId: string;
  amount: number;
  amountMinor: number;
  currency: "INR";
  keyId: string;
}> {
  if (params.input.paymentMethod !== "razorpay_full" && params.input.paymentMethod !== "razorpay_advance") {
    throw new PaymentServiceError("INVALID_PAYMENT_METHOD", "This order does not support online payment.", 400);
  }

  const context = await prepareOrderPricingContext({ uid: params.uid, input: params.input });
  const amounts = calculatePaymentAmountsFromInput(
    params.input.paymentMethod,
    context.amounts.totalAmount,
    context.amounts.totalAmount
  );

  const receipt = `chk_${randomUUID().slice(0, 8)}`;
  const rzpOrder = await createRazorpayOrder({
    amountMinor: amounts.amountMinor,
    currency: "INR",
    receipt,
    notes: {
      checkout: "1",
      customerId: params.uid,
      isAdvance: String(amounts.isAdvance),
      shopId: params.input.shopId,
    },
  });

  const keyId = process.env.RAZORPAY_KEY_ID!;
  return {
    razorpayOrderId: rzpOrder.id,
    amount: amounts.amountToPay,
    amountMinor: amounts.amountMinor,
    currency: "INR",
    keyId,
  };
}

export async function verifyPaymentAndCreateOrder(params: {
  uid: string;
  userName?: string;
  userPhone?: string;
  userEmail?: string;
  input: CreateOrderRequest;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}): Promise<{
  payment: Awaited<ReturnType<typeof updatePaymentRecord>>;
  order: OrderApi;
}> {
  const isValidSignature = verifyRazorpaySignature({
    orderId: params.razorpayOrderId,
    paymentId: params.razorpayPaymentId,
    signature: params.razorpaySignature,
  });

  if (!isValidSignature) {
    throw new PaymentServiceError("INVALID_SIGNATURE", "Payment signature verification failed.", 400);
  }

  const [rzpPayment, context] = await Promise.all([
    fetchRazorpayPayment(params.razorpayPaymentId),
    prepareOrderPricingContext({ uid: params.uid, input: params.input }),
  ]);

  if (rzpPayment.status !== "captured") {
    throw new PaymentServiceError("PAYMENT_NOT_CAPTURED", `Payment status: ${rzpPayment.status}`, 400);
  }

  if (rzpPayment.order_id !== params.razorpayOrderId) {
    throw new PaymentServiceError("ORDER_ID_MISMATCH", "Payment order ID does not match.", 400);
  }

  const expected = calculatePaymentAmountsFromInput(
    params.input.paymentMethod,
    context.amounts.totalAmount,
    context.amounts.totalAmount
  );
  const capturedAmount = fromMinorUnits(Number(rzpPayment.amount));
  if (Math.abs(capturedAmount - expected.amountToPay) > 0.01) {
    throw new PaymentServiceError("AMOUNT_MISMATCH", "Captured amount does not match expected amount.", 400);
  }

  // Deterministic id makes verification idempotent and race-safe.
  const paymentId = `rzp_${params.razorpayPaymentId}`;
  const db = getAdminDb();
  const existingPayment = await getPaymentById(paymentId);
  if (existingPayment) {
    if (existingPayment.customerId !== params.uid) {
      throw new PaymentServiceError("UNAUTHORIZED", "Payment does not belong to this customer.", 403);
    }
    const order = await getOrderByIdForCustomer(existingPayment.orderId, params.uid);
    if (order) return { payment: existingPayment, order };
  }

  const orderId = randomUUID();
  const isFullyPaid = capturedAmount + 0.01 >= context.amounts.totalAmount;
  const { order, documents } = buildOrderWrite({
    uid: params.uid,
    userName: params.userName,
    userPhone: params.userPhone,
    userEmail: params.userEmail,
    input: params.input,
    context,
    orderId,
    initialPayment: {
      paymentId,
      amountPaid: capturedAmount,
      status: isFullyPaid ? "captured" : "partially_paid",
    },
  });

  // Create order + captured payment atomically after verification.
  await db.runTransaction(async (tx) => {
    const orderRef = db.collection("orders").doc(orderId);
    const paymentRef = getPaymentRef(paymentId);

    const existing = await tx.get(paymentRef);
    if (existing.exists) return; // idempotent retry

    tx.set(orderRef, order);
    for (const doc of documents) {
      tx.set(orderRef.collection("documents").doc(doc.id), doc.data);
    }
    tx.set(paymentRef, {
      orderId,
      customerId: params.uid,
      gateway: "razorpay",
      razorpayOrderId: params.razorpayOrderId,
      razorpayPaymentId: params.razorpayPaymentId,
      razorpaySignature: params.razorpaySignature,
      amount: capturedAmount,
      amountMinor: Math.round(capturedAmount * 100),
      currency: "INR",
      status: "captured",
      isAdvance: !isFullyPaid,
      failureReason: null,
      method: rzpPayment.method ?? null,
      processedEventIds: [],
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  });

  const [createdOrder, createdPayment] = await Promise.all([
    getOrderByIdForCustomer(orderId, params.uid),
    getPaymentById(paymentId),
  ]);

  if (!createdOrder || !createdPayment) {
    throw new PaymentServiceError("ORDER_CREATE_FAILED", "Payment verified but order could not be loaded.", 500);
  }

  try {
    await notifyOrderPlaced(createdOrder);
    await notifyPaymentReceived(createdOrder, capturedAmount);
  } catch (error) {
    console.error("Failed to create order notifications", error);
  }

  return { payment: createdPayment, order: createdOrder };
}

// Legacy functions kept for any existing pending-payment orders/webhook reconciliation.
export async function createRazorpayOrderForCustomer(params: {
  uid: string;
  orderId: string;
  mode: "full" | "advance";
}): Promise<{
  razorpayOrderId: string;
  amount: number;
  amountMinor: number;
  currency: "INR";
  keyId: string;
  order: OrderApi;
  paymentId: string;
}> {
  const order = await getOrderByIdForCustomer(params.orderId, params.uid);
  if (!order) {
    throw new PaymentServiceError("ORDER_NOT_FOUND", "Order not found.", 404);
  }

  if (order.paymentStatus === "captured" && order.balanceDue === 0) {
    throw new PaymentServiceError("ORDER_ALREADY_PAID", "Order is already fully paid.", 409);
  }

  if (order.paymentMethod !== "razorpay_full" && order.paymentMethod !== "razorpay_advance") {
    throw new PaymentServiceError("INVALID_PAYMENT_METHOD", "This order does not support online payment.", 400);
  }

  if (order.orderStatus === "cancelled") {
    throw new PaymentServiceError("ORDER_CANCELLED", "Cannot create payment for cancelled order.", 409);
  }

  const amounts = calculatePaymentAmounts(order, params.mode);

  const existingPayment = order.latestPaymentId ? await getPaymentById(order.latestPaymentId) : null;
  if (existingPayment && existingPayment.status === "pending" && existingPayment.razorpayOrderId) {
    const rzpOrder = await fetchRazorpayOrder(existingPayment.razorpayOrderId);
    if (rzpOrder.status === "created" || rzpOrder.status === "attempted") {
      const keyId = process.env.RAZORPAY_KEY_ID!;
      return {
        razorpayOrderId: rzpOrder.id,
        amount: existingPayment.amount,
        amountMinor: existingPayment.amountMinor,
        currency: "INR",
        keyId,
        order,
        paymentId: existingPayment.id,
      };
    }
  }

  const paymentId = randomUUID();
  const receipt = `ord_${order.id.slice(0, 8)}_${paymentId.slice(0, 8)}`;

  const rzpOrder = await createRazorpayOrder({
    amountMinor: amounts.amountMinor,
    currency: "INR",
    receipt,
    notes: {
      orderId: order.id,
      paymentId,
      isAdvance: String(amounts.isAdvance),
      customerId: params.uid,
    },
  });

  const payment = await createPaymentRecord({
    paymentId,
    orderId: order.id,
    customerId: params.uid,
    gateway: "razorpay",
    razorpayOrderId: rzpOrder.id,
    amount: amounts.amountToPay,
    amountMinor: amounts.amountMinor,
    currency: "INR",
    status: "created",
    isAdvance: amounts.isAdvance,
    failureReason: null,
    method: null,
  });

  const keyId = process.env.RAZORPAY_KEY_ID!;
  return {
    razorpayOrderId: rzpOrder.id,
    amount: payment.amount,
    amountMinor: payment.amountMinor,
    currency: "INR",
    keyId,
    order,
    paymentId: payment.id,
  };
}

export async function verifyPaymentAndUpdateOrder(params: {
  uid: string;
  orderId: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}): Promise<{
  payment: Awaited<ReturnType<typeof updatePaymentRecord>>;
  order: OrderApi;
}> {
  const order = await getOrderByIdForCustomer(params.orderId, params.uid);
  if (!order) {
    throw new PaymentServiceError("ORDER_NOT_FOUND", "Order not found.", 404);
  }

  const payment = await findPaymentByRazorpayOrderId(params.razorpayOrderId);
  if (!payment) {
    throw new PaymentServiceError("PAYMENT_NOT_FOUND", "Payment record not found.", 404);
  }

  if (payment.customerId !== params.uid) {
    throw new PaymentServiceError("UNAUTHORIZED", "Payment does not belong to this customer.", 403);
  }

  if (payment.razorpayPaymentId) {
    if (payment.razorpayPaymentId === params.razorpayPaymentId) {
      return { payment, order };
    }
    throw new PaymentServiceError("PAYMENT_ALREADY_PROCESSED", "Payment already processed with different payment ID.", 409);
  }

  const isValidSignature = verifyRazorpaySignature({
    orderId: params.razorpayOrderId,
    paymentId: params.razorpayPaymentId,
    signature: params.razorpaySignature,
  });

  if (!isValidSignature) {
    await updatePaymentRecord(payment.id, {
      status: "failed",
      failureReason: "Invalid signature verification",
      razorpayPaymentId: params.razorpayPaymentId,
      razorpaySignature: params.razorpaySignature,
    });
    throw new PaymentServiceError("INVALID_SIGNATURE", "Payment signature verification failed.", 400);
  }

  const rzpPayment = await fetchRazorpayPayment(params.razorpayPaymentId);

  if (rzpPayment.status !== "captured") {
    await updatePaymentRecord(payment.id, {
      status: "failed",
      failureReason: `Payment not captured: ${rzpPayment.status}`,
      razorpayPaymentId: params.razorpayPaymentId,
      razorpaySignature: params.razorpaySignature,
      method: rzpPayment.method,
    });
    throw new PaymentServiceError("PAYMENT_NOT_CAPTURED", `Payment status: ${rzpPayment.status}`, 400);
  }

  const capturedAmount = fromMinorUnits(Number(rzpPayment.amount));
  const expectedAmount = payment.amount;

  if (Math.abs(capturedAmount - expectedAmount) > 0.01) {
    await updatePaymentRecord(payment.id, {
      status: "failed",
      failureReason: `Amount mismatch: expected ${expectedAmount}, got ${capturedAmount}`,
      razorpayPaymentId: params.razorpayPaymentId,
      razorpaySignature: params.razorpaySignature,
      method: rzpPayment.method,
    });
    throw new PaymentServiceError("AMOUNT_MISMATCH", "Captured amount does not match expected amount.", 400);
  }

  if (rzpPayment.order_id !== params.razorpayOrderId) {
    await updatePaymentRecord(payment.id, {
      status: "failed",
      failureReason: "Payment order ID mismatch",
      razorpayPaymentId: params.razorpayPaymentId,
      razorpaySignature: params.razorpaySignature,
      method: rzpPayment.method,
    });
    throw new PaymentServiceError("ORDER_ID_MISMATCH", "Payment order ID does not match.", 400);
  }

  const updatedPayment = await updatePaymentRecord(payment.id, {
    razorpayPaymentId: params.razorpayPaymentId,
    razorpaySignature: params.razorpaySignature,
    status: "captured",
    failureReason: null,
    method: rzpPayment.method,
  });

  if (!updatedPayment) {
    throw new PaymentServiceError("PAYMENT_UPDATE_FAILED", "Failed to update payment record.", 500);
  }

  await reconcileOrderPayment(order.id, payment.id);
  const refreshedOrder = await getOrderByIdForCustomer(order.id, params.uid);
  const finalOrder = refreshedOrder ?? order;

  try {
    await notifyPaymentReceived(finalOrder, capturedAmount);
  } catch (error) {
    console.error("Failed to create payment-received notification", error);
  }

  return { payment: updatedPayment, order: finalOrder };
}

export async function processWebhookEvent(params: {
  rawBody: string;
  signature: string;
  eventType: string;
  eventId: string;
  payload: Record<string, unknown>;
}): Promise<{ success: boolean; message: string }> {
  const isValidSignature = verifyRazorpayWebhookSignature({
    payload: params.rawBody,
    signature: params.signature,
  });

  if (!isValidSignature) {
    return { success: false, message: "Invalid webhook signature" };
  }

  const existingEvent = await findWebhookEventById(params.eventId);
  if (existingEvent) {
    if (existingEvent.status === "processed") {
      return { success: true, message: "Event already processed" };
    }
    if (existingEvent.status === "failed") {
      return { success: false, message: "Event previously failed" };
    }
  }

  await createWebhookEvent({
    eventId: params.eventId,
    eventType: params.eventType,
    orderId: null,
    paymentId: null,
    payloadFingerprint: generateFingerprint(params.rawBody),
  });

  try {
    await handleWebhookEventType(params);
    await updateWebhookEvent(params.eventId, {
      status: "processed",
      processedAt: FieldValue.serverTimestamp(),
    });
    return { success: true, message: "Event processed successfully" };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
      await updateWebhookEvent(params.eventId, {
        status: "failed",
        error: message,
        processedAt: FieldValue.serverTimestamp(),
      });
    return { success: false, message };
  }
}

async function handleWebhookEventType(params: {
  eventType: string;
  eventId: string;
  payload: Record<string, unknown>;
}): Promise<void> {
  const paymentEntity = params.payload.payment as Record<string, unknown> | undefined;
  const orderEntity = params.payload.order as Record<string, unknown> | undefined;

  const razorpayPaymentId = paymentEntity?.id as string | undefined;
  const razorpayOrderId = paymentEntity?.order_id as string | undefined ?? orderEntity?.id as string | undefined;

  if (!razorpayPaymentId || !razorpayOrderId) {
    throw new Error("Missing payment or order ID in webhook payload");
  }

  const payment = await findPaymentByRazorpayOrderId(razorpayOrderId);
  if (!payment) {
    // New flow creates payment record only after verify; webhook may arrive before verify.
    // Ignore safely - client verify will place the order.
    return;
  }

  const alreadyProcessed = payment.processedEventIds.includes(params.eventId);
  if (alreadyProcessed) {
    return;
  }

  await appendProcessedEventId(payment.id, params.eventId);

  switch (params.eventType) {
    case "payment.captured": {
      if (payment.status === "captured") return;

      if (payment.razorpayPaymentId && payment.razorpayPaymentId !== razorpayPaymentId) {
        throw new Error("Duplicate payment ID for existing payment record");
      }

      const rzpPayment = await fetchRazorpayPayment(razorpayPaymentId);

      if (rzpPayment.status !== "captured") {
        throw new Error(`Payment not captured: ${rzpPayment.status}`);
      }

      const capturedAmount = fromMinorUnits(Number(rzpPayment.amount));
      if (Math.abs(capturedAmount - payment.amount) > 0.01) {
        throw new Error(`Amount mismatch: expected ${payment.amount}, got ${capturedAmount}`);
      }

      await updatePaymentRecord(payment.id, {
        razorpayPaymentId,
        razorpaySignature: null,
        status: "captured",
        failureReason: null,
        method: rzpPayment.method,
      });

      await reconcileOrderPayment(payment.orderId, payment.id);
      const capturedOrder = await getOrderById(payment.orderId);
      if (capturedOrder) {
        try {
          await notifyPaymentReceived(capturedOrder, capturedAmount);
        } catch (error) {
          console.error("Failed to create payment-received notification", error);
        }
      }
      break;
    }

    case "payment.failed": {
      const failureReason = (paymentEntity?.error_description as string) ?? "Payment failed";
      await updatePaymentRecord(payment.id, {
        razorpayPaymentId,
        razorpaySignature: null,
        status: "failed",
        failureReason,
        method: paymentEntity?.method as string | null,
      });
      await updateOrderPaymentStatus(payment.orderId, "failed");
      const failedOrder = await getOrderById(payment.orderId);
      if (failedOrder) {
        try {
          await notifyPaymentFailed(failedOrder);
        } catch (error) {
          console.error("Failed to create payment-failed notification", error);
        }
      }
      break;
    }

    case "payment.authorized": {
      if (payment.status === "created" || payment.status === "pending") {
        await updatePaymentRecord(payment.id, {
          razorpayPaymentId,
          razorpaySignature: null,
          status: "authorized",
          failureReason: null,
          method: paymentEntity?.method as string | null,
        });
      }
      break;
    }

    case "refund.created":
    case "refund.processed": {
      await updatePaymentRecord(payment.id, {
        status: "refunded",
        failureReason: null,
      });
      await updateOrderPaymentStatus(payment.orderId, "refunded");
      const refundedOrder = await getOrderById(payment.orderId);
      if (refundedOrder) {
        try {
          await notifyPaymentRefunded(refundedOrder);
        } catch (error) {
          console.error("Failed to create payment-refunded notification", error);
        }
      }
      break;
    }

    default: {
      await updateWebhookEvent(params.eventId, {
        status: "ignored",
      });
    }
  }
}

async function updateOrderPaymentStatus(orderId: string, paymentStatus: PaymentStatus): Promise<void> {
  const db = getAdminDb();
  const orderRef = db.collection("orders").doc(orderId);

  const orderSnap = await orderRef.get();
  if (!orderSnap.exists) return;

  const currentPaymentStatus = (orderSnap.data()?.paymentStatus as PaymentStatus) ?? "pending";

  if (canTransitionPaymentStatus(currentPaymentStatus, paymentStatus)) {
    await orderRef.update({
      paymentStatus,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
}

function generateFingerprint(payload: string): string {
  return createHash("sha256").update(payload).digest("hex").slice(0, 32);
}

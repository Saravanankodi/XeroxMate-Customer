import "server-only";

import { randomUUID } from "node:crypto";
import { createHash } from "node:crypto";

import { getAdminDb } from "@/server/firebase/admin";
import { FieldValue } from "firebase-admin/firestore";

import { getOrderByIdForCustomer } from "@/server/order/order-repository";
import {
  type OrderApi,
  type PaymentStatus,
  canTransitionPaymentStatus,
  getOnlinePayableAmount,
} from "@/server/order/order-types";
import {
  appendProcessedEventId,
  createPaymentRecord,
  createWebhookEvent,
  findPaymentByRazorpayOrderId,
  findWebhookEventById,
  updatePaymentRecord,
  updateWebhookEvent,
} from "@/server/payment/payment-repository";
import { findCheckoutByRazorpayOrderId, updateCheckout } from "@/server/payment/checkout-repository";
import { finalizeCheckoutFromWebhook } from "@/server/payment/checkout-service";
import { reconcileOrderPayment } from "@/server/payment/payment-reconcile";
import {
  createRazorpayOrder,
  fetchRazorpayOrder,
  fetchRazorpayPayment,
  verifyRazorpaySignature,
  verifyRazorpayWebhookSignature,
} from "@/server/payment/razorpay-client";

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

export function calculatePaymentAmounts(
  order: OrderApi,
  mode: "full" | "advance"
): PaymentAmounts {
  const { totalAmount, balanceDue, paymentMethod } = order;
  void mode; // client hint only; stored payment method decides the share

  // The payment method stored on the order is authoritative:
  // pay full -> 100%, pay advance -> 50%, offline methods -> not payable online.
  const online = getOnlinePayableAmount(paymentMethod, totalAmount);

  if (online.percent <= 0) {
    throw new PaymentServiceError(
      "INVALID_PAYMENT_METHOD",
      `Online payment not available for payment method: ${paymentMethod}`,
      400
    );
  }

  // `mode` is only a client hint; the configured share of the total wins.
  const target = online.amount > 0 ? online.amount : order.onlinePayableAmount;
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

  if (amounts.amountToPay <= 0) {
    throw new PaymentServiceError("NOTHING_TO_PAY", "No amount due for payment.", 400);
  }

  const existingPayment = await findPaymentByRazorpayOrderId(order.latestPaymentId ?? "");
  if (existingPayment && existingPayment.status === "pending") {
    const rzpOrder = await fetchRazorpayOrder(existingPayment.razorpayOrderId!);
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

  // Reflect the captured amount on the order immediately so the customer sees
  // the correct paid/balance values without waiting for the async webhook.
  await reconcileOrderPayment(order.id, payment.id);
  const refreshedOrder = await getOrderByIdForCustomer(order.id, params.uid);

  return { payment: updatedPayment, order: refreshedOrder ?? order };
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
    // With post-payment order creation, a customer who closes the tab before
    // client-side verification leaves no payment record yet. Let the webhook
    // finalize the checkout and create the order.
    const checkout = await findCheckoutByRazorpayOrderId(razorpayOrderId);
    if (checkout) {
      if (params.eventType === "payment.captured") {
        await finalizeCheckoutFromWebhook({
          razorpayOrderId,
          razorpayPaymentId,
          method: (paymentEntity?.method as string | undefined) ?? null,
        });
        return;
      }
      if (params.eventType === "payment.failed") {
        const failureReason = (paymentEntity?.error_description as string) ?? "Payment failed";
        await updateCheckout(checkout.id, {
          status: "failed",
          failureReason,
          razorpayPaymentId,
        });
        return;
      }
      if (params.eventType === "payment.authorized") {
        await updateCheckout(checkout.id, { razorpayPaymentId });
        return;
      }
    }
    throw new Error(`Payment not found for Razorpay order: ${razorpayOrderId}`);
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
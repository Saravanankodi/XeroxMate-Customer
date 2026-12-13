import "server-only";

import { randomUUID } from "node:crypto";

import {
  type OrderApi,
  type PaymentApi,
  getOnlinePayableAmount,
} from "@/server/order/order-types";
import { getOrderByIdForCustomer } from "@/server/order/order-repository";
import {
  OrderServiceError,
  createOrderForCustomer,
  quoteOrderForCustomer,
} from "@/server/order/order-service";
import {
  createPaymentRecord,
  findPaymentByRazorpayPaymentId,
  getPaymentById,
  updatePaymentRecord,
} from "@/server/payment/payment-repository";
import { reconcileOrderPayment } from "@/server/payment/payment-reconcile";
import {
  type CheckoutApi,
  type CheckoutMode,
} from "@/server/payment/checkout-types";
import type { OrderAmountBreakdown } from "@/lib/pricing";
import {
  createCheckout,
  findCheckoutByRazorpayOrderId,
  getCheckoutById,
  updateCheckout,
} from "@/server/payment/checkout-repository";
import {
  createRazorpayOrder,
  fetchRazorpayPayment,
  verifyRazorpaySignature,
} from "@/server/payment/razorpay-client";
import type { CreateOrderRequest } from "@/server/order/order-validation";

export class CheckoutServiceError extends Error {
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

export type CreateCheckoutResult = {
  checkoutId: string;
  razorpayOrderId: string;
  amount: number;
  amountMinor: number;
  currency: "INR";
  keyId: string;
  orderTotal: number;
};

export type FinalizedCheckout = {
  order: OrderApi;
  payment: PaymentApi;
};

function toCheckoutError(error: unknown): never {
  if (error instanceof OrderServiceError) {
    throw new CheckoutServiceError(error.code, error.message, error.status);
  }
  throw error;
}

/**
 * Price the order and open a Razorpay order for it, persisting a checkout
 * session. No Firestore order is created here — that only happens after the
 * payment is verified as captured.
 */
export async function createCheckoutForCustomer(params: {
  uid: string;
  userName?: string;
  userPhone?: string;
  userEmail?: string;
  input: CreateOrderRequest;
  mode: CheckoutMode;
}): Promise<CreateCheckoutResult> {
  const { uid, input } = params;

  if (input.paymentMethod !== "razorpay_full" && input.paymentMethod !== "razorpay_advance") {
    throw new CheckoutServiceError(
      "INVALID_PAYMENT_METHOD",
      "This payment method does not support online checkout.",
      400
    );
  }

  let amounts: OrderAmountBreakdown;
  try {
    amounts = await quoteOrderForCustomer({ uid, input });
  } catch (error) {
    toCheckoutError(error);
  }

  const online = getOnlinePayableAmount(input.paymentMethod, amounts.totalAmount);
  if (online.percent <= 0 || online.amount <= 0) {
    throw new CheckoutServiceError("NOTHING_TO_PAY", "No amount is due for online payment.", 400);
  }

  const checkoutId = randomUUID();
  const amountMinor = Math.round(online.amount * 100);
  const isAdvance = online.percent < 100;

  const razorpayOrder = await createRazorpayOrder({
    amountMinor,
    currency: "INR",
    receipt: `chk_${checkoutId.slice(0, 8)}`,
    notes: {
      checkoutId,
      customerId: uid,
      isAdvance: String(isAdvance),
    },
  });

  await createCheckout({
    checkoutId,
    customerId: uid,
    customer: {
      name: (params.userName ?? "").trim(),
      phone: (params.userPhone ?? "").trim(),
      email: (params.userEmail ?? "").trim(),
    },
    idempotencyKey: input.idempotencyKey,
    orderInput: input,
    mode: params.mode,
    razorpayOrderId: razorpayOrder.id,
    amount: online.amount,
    amountMinor,
    orderTotal: amounts.totalAmount,
    currency: "INR",
    isAdvance,
    status: "created",
  });

  const keyId = process.env.RAZORPAY_KEY_ID;
  if (!keyId) {
    throw new CheckoutServiceError(
      "PAYMENT_NOT_CONFIGURED",
      "Razorpay is not configured on the server.",
      500
    );
  }

  return {
    checkoutId,
    razorpayOrderId: razorpayOrder.id,
    amount: online.amount,
    amountMinor,
    currency: "INR",
    keyId,
    orderTotal: amounts.totalAmount,
  };
}

/** Client-side success handler: verify signature, then create + settle the order. */
export async function verifyCheckoutAndCreateOrder(params: {
  uid: string;
  checkoutId: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}): Promise<FinalizedCheckout> {
  const checkout = await getCheckoutById(params.checkoutId);
  if (!checkout) {
    throw new CheckoutServiceError("CHECKOUT_NOT_FOUND", "Checkout not found.", 404);
  }
  if (checkout.customerId !== params.uid) {
    throw new CheckoutServiceError("UNAUTHORIZED", "Checkout does not belong to this customer.", 403);
  }
  if (checkout.razorpayOrderId !== params.razorpayOrderId) {
    throw new CheckoutServiceError(
      "ORDER_MISMATCH",
      "Payment order does not match this checkout.",
      400
    );
  }
  if (checkout.status === "completed" && checkout.orderId) {
    return reloadCompletedCheckout(checkout);
  }

  const isValidSignature = verifyRazorpaySignature({
    orderId: params.razorpayOrderId,
    paymentId: params.razorpayPaymentId,
    signature: params.razorpaySignature,
  });
  if (!isValidSignature) {
    await updateCheckout(checkout.id, {
      status: "failed",
      failureReason: "Invalid signature verification",
      razorpayPaymentId: params.razorpayPaymentId,
    });
    throw new CheckoutServiceError(
      "INVALID_SIGNATURE",
      "Payment signature verification failed.",
      400
    );
  }

  return finalizeCheckout(checkout, {
    razorpayPaymentId: params.razorpayPaymentId,
    razorpaySignature: params.razorpaySignature,
    method: null,
  });
}

/** Webhook fallback when the customer closes the tab before client verification. */
export async function finalizeCheckoutFromWebhook(params: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  method?: string | null;
}): Promise<FinalizedCheckout> {
  const checkout = await findCheckoutByRazorpayOrderId(params.razorpayOrderId);
  if (!checkout) {
    throw new CheckoutServiceError(
      "CHECKOUT_NOT_FOUND",
      `Checkout not found for Razorpay order: ${params.razorpayOrderId}`,
      404
    );
  }
  if (checkout.status === "completed" && checkout.orderId) {
    return reloadCompletedCheckout(checkout);
  }

  return finalizeCheckout(checkout, {
    razorpayPaymentId: params.razorpayPaymentId,
    razorpaySignature: null,
    method: params.method ?? null,
  });
}

async function reloadCompletedCheckout(checkout: CheckoutApi): Promise<FinalizedCheckout> {
  const order = checkout.orderId
    ? await getOrderByIdForCustomer(checkout.orderId, checkout.customerId)
    : null;
  const payment = checkout.paymentId ? await getPaymentById(checkout.paymentId) : null;

  if (!order || !payment) {
    throw new CheckoutServiceError(
      "CHECKOUT_INCOMPLETE",
      "Checkout is marked complete but its order or payment is missing.",
      500
    );
  }

  return { order, payment };
}

async function finalizeCheckout(
  checkout: CheckoutApi,
  paymentInfo: {
    razorpayPaymentId: string;
    razorpaySignature: string | null;
    method: string | null;
  }
): Promise<FinalizedCheckout> {
  // Idempotency: webhook and client verify can race. If the payment was already
  // recorded, reuse the existing order instead of creating a duplicate.
  const existingPayment = await findPaymentByRazorpayPaymentId(paymentInfo.razorpayPaymentId);
  if (existingPayment && existingPayment.status === "captured") {
    const existingOrder = await getOrderByIdForCustomer(
      existingPayment.orderId,
      checkout.customerId
    );
    if (existingOrder) {
      await updateCheckout(checkout.id, {
        status: "completed",
        orderId: existingOrder.id,
        paymentId: existingPayment.id,
        razorpayPaymentId: paymentInfo.razorpayPaymentId,
      });
      return { order: existingOrder, payment: existingPayment };
    }
  }

  const razorpayPayment = await fetchRazorpayPayment(paymentInfo.razorpayPaymentId);

  if (razorpayPayment.status !== "captured") {
    await updateCheckout(checkout.id, {
      status: "failed",
      failureReason: `Payment not captured: ${razorpayPayment.status}`,
      razorpayPaymentId: paymentInfo.razorpayPaymentId,
    });
    throw new CheckoutServiceError(
      "PAYMENT_NOT_CAPTURED",
      `Payment status: ${razorpayPayment.status}`,
      400
    );
  }

  if (razorpayPayment.order_id !== checkout.razorpayOrderId) {
    await updateCheckout(checkout.id, {
      status: "failed",
      failureReason: "Payment order ID mismatch",
      razorpayPaymentId: paymentInfo.razorpayPaymentId,
    });
    throw new CheckoutServiceError(
      "ORDER_ID_MISMATCH",
      "Payment order ID does not match the checkout.",
      400
    );
  }

  const capturedAmount = roundMoney(Number(razorpayPayment.amount) / 100);
  if (Math.abs(capturedAmount - checkout.amount) > 0.01) {
    await updateCheckout(checkout.id, {
      status: "failed",
      failureReason: `Amount mismatch: expected ${checkout.amount}, got ${capturedAmount}`,
      razorpayPaymentId: paymentInfo.razorpayPaymentId,
    });
    throw new CheckoutServiceError(
      "AMOUNT_MISMATCH",
      "Captured amount does not match the checkout amount.",
      400
    );
  }

  // Re-price with the same server logic used at checkout time. If the price
  // moved (e.g. shop pricing changed mid-flow), refuse to silently create an
  // order for a different total than was charged.
  let amounts: OrderAmountBreakdown;
  try {
    amounts = await quoteOrderForCustomer({
      uid: checkout.customerId,
      input: checkout.orderInput,
    });
  } catch (error) {
    toCheckoutError(error);
  }

  if (Math.abs(amounts.totalAmount - checkout.orderTotal) > 0.01) {
    await updateCheckout(checkout.id, {
      status: "failed",
      failureReason: `Price changed: expected ${checkout.orderTotal}, now ${amounts.totalAmount}`,
      razorpayPaymentId: paymentInfo.razorpayPaymentId,
    });
    throw new CheckoutServiceError(
      "PRICE_CHANGED",
      "The order price changed after payment. Please contact support for a refund.",
      409
    );
  }

  const online = getOnlinePayableAmount(checkout.orderInput.paymentMethod, amounts.totalAmount);
  const fullyPaid = online.percent >= 100;

  let order: OrderApi;
  try {
    const result = await createOrderForCustomer({
      uid: checkout.customerId,
      userName: checkout.customer.name,
      userPhone: checkout.customer.phone,
      userEmail: checkout.customer.email,
      input: checkout.orderInput,
      paymentOverride: {
        orderStatus: "awaiting_acceptance",
        paymentStatus: fullyPaid ? "captured" : "partially_paid",
        amountPaid: online.amount,
        balanceDue: roundMoney(amounts.totalAmount - online.amount),
      },
    });
    order = result.order;
  } catch (error) {
    toCheckoutError(error);
  }

  // Deterministic payment id so verify/webhook races converge on one record.
  const paymentId = `rp_${paymentInfo.razorpayPaymentId}`;
  let payment: PaymentApi | null = await getPaymentById(paymentId);
  if (!payment) {
    payment = await createPaymentRecord({
      paymentId,
      orderId: order.id,
      customerId: checkout.customerId,
      gateway: "razorpay",
      razorpayOrderId: checkout.razorpayOrderId,
      amount: checkout.amount,
      amountMinor: checkout.amountMinor,
      currency: "INR",
      status: "captured",
      isAdvance: checkout.isAdvance,
      failureReason: null,
      method: paymentInfo.method,
      razorpayPaymentId: paymentInfo.razorpayPaymentId,
      razorpaySignature: paymentInfo.razorpaySignature,
    });
  } else {
    const updated = await updatePaymentRecord(payment.id, {
      status: "captured",
      failureReason: null,
      method: paymentInfo.method,
      razorpayPaymentId: paymentInfo.razorpayPaymentId,
      razorpaySignature: paymentInfo.razorpaySignature,
    });
    payment = updated ?? payment;
  }

  if (!payment) {
    throw new CheckoutServiceError(
      "PAYMENT_RECORD_FAILED",
      "Could not persist the payment record.",
      500
    );
  }

  await reconcileOrderPayment(order.id, payment.id);
  const refreshedOrder = await getOrderByIdForCustomer(order.id, checkout.customerId);

  await updateCheckout(checkout.id, {
    status: "completed",
    orderId: order.id,
    paymentId: payment.id,
    razorpayPaymentId: paymentInfo.razorpayPaymentId,
  });

  return { order: refreshedOrder ?? order, payment };
}

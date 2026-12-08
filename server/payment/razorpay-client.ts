
import "server-only";

import Razorpay from "razorpay";
import { createHmac } from "node:crypto";

import type { Orders } from "razorpay/dist/types/orders";
import type { Payments } from "razorpay/dist/types/payments";

type RazorpayOrder = Orders.RazorpayOrder;
type RazorpayPayment = Payments.RazorpayPayment;

let razorpayInstance: Razorpay | null = null;

export function getRazorpayClient(): Razorpay {
  if (razorpayInstance) return razorpayInstance;

  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;

  if (!keyId || !keySecret) {
    throw new Error(
      "Razorpay credentials not configured. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET."
    );
  }

  razorpayInstance = new Razorpay({
    key_id: keyId,
    key_secret: keySecret,
  });

  return razorpayInstance;
}

export function createRazorpayOrder(params: {
  amountMinor: number;
  currency: "INR";
  receipt: string;
  notes?: Record<string, string>;
}): Promise<RazorpayOrder> {
  const client = getRazorpayClient();

  return client.orders.create({
    amount: params.amountMinor,
    currency: params.currency,
    receipt: params.receipt,
    notes: params.notes,
    payment_capture: true,
  });
}

export function fetchRazorpayOrder(
  orderId: string
): Promise<RazorpayOrder> {
  const client = getRazorpayClient();
  return client.orders.fetch(orderId);
}

export function fetchRazorpayPayment(
  paymentId: string
): Promise<RazorpayPayment> {
  const client = getRazorpayClient();
  return client.payments.fetch(paymentId);
}

export function verifyRazorpaySignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
}): boolean {
  const keySecret = process.env.RAZORPAY_KEY_SECRET;

  if (!keySecret) {
    throw new Error("Razorpay key secret not configured.");
  }

  const expectedSignature = createHmac("sha256", keySecret)
    .update(`${params.orderId}|${params.paymentId}`)
    .digest("hex");

  return expectedSignature === params.signature;
}

export function verifyRazorpayWebhookSignature(params: {
  payload: string;
  signature: string;
}): boolean {
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;

  if (!webhookSecret) {
    throw new Error("Razorpay webhook secret not configured.");
  }

  const expectedSignature = createHmac("sha256", webhookSecret)
    .update(params.payload)
    .digest("hex");

  return expectedSignature === params.signature;
}

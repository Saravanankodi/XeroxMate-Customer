import "server-only";

import { FieldValue } from "firebase-admin/firestore";

import { getAdminDb } from "@/server/firebase/admin";
import { findPaymentsForOrder } from "@/server/payment/payment-repository";

/**
 * Recompute the paid/balance state of an order from its captured payments.
 * Shared by the post-verify flow and the webhook fallback.
 */
export async function reconcileOrderPayment(orderId: string, paymentId: string): Promise<void> {
  const db = getAdminDb();
  const orderRef = db.collection("orders").doc(orderId);

  const payments = await findPaymentsForOrder(orderId);
  const capturedPayments = payments.filter((p) => p.status === "captured");
  const totalPaid = capturedPayments.reduce((sum, p) => sum + p.amount, 0);

  const orderSnap = await orderRef.get();
  const orderData = orderSnap.data() ?? {};
  const totalAmount = (orderData.totalAmount as number) ?? 0;
  const orderStatus = orderData.orderStatus as string | undefined;

  const update: Record<string, unknown> = {
    amountPaid: totalPaid,
    balanceDue: Math.max(0, totalAmount - totalPaid),
    paymentStatus: totalPaid >= totalAmount ? "captured" : "partially_paid",
    latestPaymentId: paymentId,
    updatedAt: FieldValue.serverTimestamp(),
  };

  // A captured payment moves a new online order into the shop's queue.
  if (totalPaid > 0 && orderStatus === "pending_payment") {
    update.orderStatus = "awaiting_acceptance";
  }

  await orderRef.update(update);
}

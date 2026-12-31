import "server-only";

import type { OrderApi } from "@/server/order/order-types";
import { createCustomerNotification } from "@/server/notification/notification-service";
import { ORDER_NOTIFICATION_TYPES } from "@/server/notification/notification-types";

function orderLabel(order: Pick<OrderApi, "id" | "orderCode">) {
  return order.orderCode || `#${order.id.slice(0, 8).toUpperCase()}`;
}

function deepLink(orderId: string) {
  return `/my-orders/${encodeURIComponent(orderId)}`;
}

export async function notifyOrderPlaced(order: Pick<OrderApi, "id" | "orderCode" | "customerId">) {
  const code = orderLabel(order);
  await createCustomerNotification({
    uid: order.customerId,
    notificationId: `order_${order.id}_placed`,
    type: ORDER_NOTIFICATION_TYPES.ORDER_PLACED,
    title: "Order placed",
    message: `Your order ${code} was placed successfully.`,
    orderId: order.id,
    orderCode: order.orderCode || null,
    deepLink: deepLink(order.id),
  });
}

export async function notifyOrderCancelled(order: Pick<OrderApi, "id" | "orderCode" | "customerId">) {
  const code = orderLabel(order);
  await createCustomerNotification({
    uid: order.customerId,
    notificationId: `order_${order.id}_cancelled`,
    type: ORDER_NOTIFICATION_TYPES.ORDER_CANCELLED,
    title: "Order cancelled",
    message: `Your order ${code} was cancelled.`,
    orderId: order.id,
    orderCode: order.orderCode || null,
    deepLink: deepLink(order.id),
  });
}

export async function notifyPaymentReceived(
  order: Pick<OrderApi, "id" | "orderCode" | "customerId">,
  amount: number,
) {
  const code = orderLabel(order);
  await createCustomerNotification({
    uid: order.customerId,
    notificationId: `order_${order.id}_payment_${Math.round(amount * 100)}`,
    type: ORDER_NOTIFICATION_TYPES.PAYMENT_RECEIVED,
    title: "Payment received",
    message: `We received your payment of ₹${amount.toFixed(2)} for order ${code}.`,
    orderId: order.id,
    orderCode: order.orderCode || null,
    deepLink: deepLink(order.id),
  });
}

export async function notifyPaymentFailed(order: Pick<OrderApi, "id" | "orderCode" | "customerId">) {
  const code = orderLabel(order);
  await createCustomerNotification({
    uid: order.customerId,
    notificationId: `order_${order.id}_payment_failed`,
    type: ORDER_NOTIFICATION_TYPES.PAYMENT_FAILED,
    title: "Payment failed",
    message: `Payment for order ${code} failed. You can try again from your order.`,
    orderId: order.id,
    orderCode: order.orderCode || null,
    deepLink: deepLink(order.id),
  });
}

export async function notifyPaymentRefunded(order: Pick<OrderApi, "id" | "orderCode" | "customerId">) {
  const code = orderLabel(order);
  await createCustomerNotification({
    uid: order.customerId,
    notificationId: `order_${order.id}_payment_refunded`,
    type: ORDER_NOTIFICATION_TYPES.PAYMENT_REFUNDED,
    title: "Payment refunded",
    message: `A refund was processed for order ${code}.`,
    orderId: order.id,
    orderCode: order.orderCode || null,
    deepLink: deepLink(order.id),
  });
}

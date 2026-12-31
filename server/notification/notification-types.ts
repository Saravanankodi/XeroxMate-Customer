export const ORDER_NOTIFICATION_TYPES = {
  ORDER_PLACED: "order_placed",
  ORDER_CANCELLED: "order_cancelled",
  PAYMENT_RECEIVED: "payment_received",
  PAYMENT_FAILED: "payment_failed",
  PAYMENT_REFUNDED: "payment_refunded",
} as const;

export type OrderNotificationType =
  (typeof ORDER_NOTIFICATION_TYPES)[keyof typeof ORDER_NOTIFICATION_TYPES];

export type CustomerNotificationDocument = {
  type: string;
  title: string;
  message: string;
  orderId: string | null;
  orderCode: string | null;
  deepLink: string | null;
  read: boolean;
  createdAt: unknown;
};

export type CustomerNotificationApi = {
  id: string;
  type: string;
  title: string;
  message: string;
  orderId: string | null;
  orderCode: string | null;
  deepLink: string | null;
  read: boolean;
  createdAt: string | null;
};

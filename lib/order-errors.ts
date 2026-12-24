const ORDER_ERROR_MESSAGES: Record<string, string> = {
  UNAUTHORIZED: "Please sign in and try again.",
  SHOP_NOT_FOUND: "The selected print shop could not be found.",
  SHOP_UNAVAILABLE: "This print shop is not accepting orders right now.",
  FULFILLMENT_NOT_SUPPORTED: "This shop does not support the selected delivery option.",
  DELIVERY_ADDRESS_REQUIRED: "Please add a delivery address to continue.",
  INVALID_UPLOAD: "One of your files could not be verified. Please re-upload it.",
  PAGE_COUNT_REQUIRED: "A file is missing its page count. Please re-upload it.",
  DUPLICATE_DOCUMENT: "The same file was added more than once.",
  INVALID_PAYMENT_METHOD: "This payment method is not available for this order.",
  NOTHING_TO_PAY: "There is no amount due for online payment.",
  ORDER_ALREADY_PAID: "This order is already fully paid.",
  ORDER_CANCELLED: "This order was cancelled and cannot be paid.",
  ORDER_NOT_FOUND: "We could not find this order.",
};

/**
 * Turn a server error payload (`{ error, code }`) into a readable message.
 * Known `code`s get a friendly string; otherwise the server's own message is
 * preferred, falling back to a generic message.
 */
export function getOrderErrorMessage(
  payload: { code?: unknown; error?: unknown } | null | undefined,
  fallback: string
): string {
  const code = typeof payload?.code === "string" ? payload.code : undefined;
  if (code && ORDER_ERROR_MESSAGES[code]) return ORDER_ERROR_MESSAGES[code];

  const message = typeof payload?.error === "string" ? payload.error.trim() : "";
  return message || fallback;
}

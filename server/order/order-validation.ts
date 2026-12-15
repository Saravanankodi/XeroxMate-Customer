import { z } from "zod";

import {
  FULFILLMENT_MODES,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_RECORD_STATUSES,
  PAYMENT_STATUSES,
} from "@/server/order/order-types";
import { printingSelectionSchema } from "@/server/printing/validation";

const trimmedString = (min: number, max: number) =>
  z.string().trim().min(min).max(max);

const phoneSchema = z
  .string()
  .trim()
  .regex(/^\d{10}$/, "Enter a valid 10-digit mobile number.");

const pinSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, "Enter a valid 6-digit PIN code.");

const currencySchema = z.literal("INR");

export const MAX_UPLOAD_FILE_SIZE_BYTES = 200 * 1024 * 1024;

export const ALLOWED_UPLOAD_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type AllowedUploadMimeType = (typeof ALLOWED_UPLOAD_MIME_TYPES)[number];

const ALLOWED_UPLOAD_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png", ".webp"] as const;

const objectKeySchema = z
  .string()
  .trim()
  .min(3)
  .max(1024)
  .regex(/^[A-Za-z0-9/_\-.]+$/, "Invalid file key.")
  .refine((value) => !value.includes(".."), "Invalid file key.");

const fileNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .refine((value) => !/[<>:"/\\|?*\u0000-\u001F]/.test(value), "Invalid file name.")
  .refine((value) => {
    const lower = value.toLowerCase();
    return ALLOWED_UPLOAD_EXTENSIONS.some((ext) => lower.endsWith(ext));
  }, "Unsupported file type.");

const uploadMimeTypeSchema = z.enum(ALLOWED_UPLOAD_MIME_TYPES);

export const orderStatusSchema = z.enum(ORDER_STATUSES);
export const paymentStatusSchema = z.enum(PAYMENT_STATUSES);
export const fulfillmentModeSchema = z.enum(FULFILLMENT_MODES);
export const paymentMethodSchema = z.enum(PAYMENT_METHODS);
export const paymentRecordStatusSchema = z.enum(PAYMENT_RECORD_STATUSES);

export const printSettingsSchema = z.object({
  paper: trimmedString(1, 80),
  color: trimmedString(1, 80),
  sides: trimmedString(1, 80),
  binding: trimmedString(1, 80),
  layout: trimmedString(1, 80),
  finishing: trimmedString(1, 80),
  orientation: trimmedString(1, 40),
  quantity: z.number().int().min(1).max(999),
  pageRange: trimmedString(1, 120),
  instructions: z.string().trim().max(300),
});

export const orderAddressSnapshotSchema = z.object({
  name: z.string().trim().max(120).default(""),
  contactNumber: z.string().trim().max(20).default(""),
  label: trimmedString(1, 40).default("Delivery"),
  building: z.string().trim().max(240).default(""),
  street: z.string().trim().max(240).default(""),
  area: z.string().trim().max(120).default(""),
  city: z.string().trim().max(120).default(""),
  pin: z.string().trim().max(10).default(""),
  /** Freeform address line from current checkout UI; used when structured fields are unavailable. */
  line1: z.string().trim().max(500).default(""),
});

export const verifiedUploadSchema = z.object({
  fileKey: objectKeySchema,
  fileName: fileNameSchema,
  fileType: uploadMimeTypeSchema,
  fileSize: z.number().int().positive().max(MAX_UPLOAD_FILE_SIZE_BYTES),
  pageCount: z.number().int().positive().max(5000).nullable().optional(),
});

export const createOrderDocumentSchema = verifiedUploadSchema.extend({
  settings: printSettingsSchema,
  /**
   * Optional paper-based printing selection. When present, the server computes
   * the authoritative page count and paper cost by re-analyzing the upload.
   */
  printing: printingSelectionSchema.optional(),
});

export const createOrderRequestSchema = z
  .object({
    shopId: trimmedString(1, 128),
    fulfillmentMode: fulfillmentModeSchema,
    deliveryAddress: orderAddressSnapshotSchema.nullable(),
    paymentMethod: paymentMethodSchema,
    customerNote: z.string().trim().max(500).default(""),
    documents: z.array(createOrderDocumentSchema).min(1).max(20),
  })
  .superRefine((value, ctx) => {
    if (value.fulfillmentMode === "delivery" && !value.deliveryAddress) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["deliveryAddress"],
        message: "Delivery address is required for delivery orders.",
      });
    }

    if (value.fulfillmentMode === "pickup" && value.deliveryAddress) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["deliveryAddress"],
        message: "Delivery address must be empty for pickup orders.",
      });
    }

    if (
      value.fulfillmentMode === "delivery" &&
      value.paymentMethod === "pay_at_shop"
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["paymentMethod"],
        message: "Pay at shop is not available for delivery orders.",
      });
    }

    if (
      value.fulfillmentMode === "pickup" &&
      value.paymentMethod === "cash_on_delivery"
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["paymentMethod"],
        message: "Cash on delivery is not available for pickup orders.",
      });
    }
  });

export type CreateOrderRequest = z.infer<typeof createOrderRequestSchema>;
export type CreateOrderDocumentInput = z.infer<typeof createOrderDocumentSchema>;

export const orderListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().trim().min(1).max(256).optional(),
  status: orderStatusSchema.optional(),
});

export type OrderListQuery = z.infer<typeof orderListQuerySchema>;

export const cancelOrderRequestSchema = z.object({
  reason: z.string().trim().max(300).optional(),
});

export type CancelOrderRequest = z.infer<typeof cancelOrderRequestSchema>;

export const reviewRequestSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).default(""),
});

export type ReviewRequest = z.infer<typeof reviewRequestSchema>;

export const createPaymentOrderRequestSchema = z.object({
  /** New flow: pass checkout payload; order is created only after verification. */
  orderPayload: createOrderRequestSchema.optional(),
  /** Legacy flow: existing pending_payment order id. */
  orderId: trimmedString(1, 128).optional(),
  /**
   * Client may request full/advance intent, but server decides the actual amount
   * from the stored order and payment rules.
   */
  mode: z.enum(["full", "advance"]),
}).superRefine((value, ctx) => {
  if (!value.orderPayload && !value.orderId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["orderPayload"],
      message: "orderPayload or orderId is required.",
    });
  }
});

export type CreatePaymentOrderRequest = z.infer<typeof createPaymentOrderRequestSchema>;

export const verifyPaymentRequestSchema = z.object({
  /** New flow: pass checkout payload; order is created only after verification. */
  orderPayload: createOrderRequestSchema.optional(),
  /** Legacy flow: existing pending_payment order id. */
  orderId: trimmedString(1, 128).optional(),
  razorpayOrderId: trimmedString(1, 256),
  razorpayPaymentId: trimmedString(1, 256),
  razorpaySignature: trimmedString(1, 512),
}).superRefine((value, ctx) => {
  if (!value.orderPayload && !value.orderId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["orderPayload"],
      message: "orderPayload or orderId is required.",
    });
  }
});

export type VerifyPaymentRequest = z.infer<typeof verifyPaymentRequestSchema>;

export const uploadPresignRequestSchema = z.object({
  fileName: fileNameSchema,
  fileType: uploadMimeTypeSchema,
  fileSize: z.number().int().positive().max(MAX_UPLOAD_FILE_SIZE_BYTES),
});

export type UploadPresignRequest = z.infer<typeof uploadPresignRequestSchema>;

export const uploadCompleteRequestSchema = verifiedUploadSchema;

export type UploadCompleteRequest = z.infer<typeof uploadCompleteRequestSchema>;

export const shopPricingSchema = z.object({
  basePrintCostPerPage: z.number().min(0).max(1000),
  colorSurchargePerPage: z.number().min(0).max(1000),
  duplexSurchargePerPage: z.number().min(-1000).max(1000),
  deliveryFee: z.number().min(0).max(10000),
  minimumOrderAmount: z.number().min(0).max(100000),
  currency: currencySchema,
});

export const shopDocumentSchema = z.object({
  name: trimmedString(2, 120),
  address: trimmedString(5, 500),
  locality: trimmedString(2, 120),
  contactPhone: phoneSchema,
  isActive: z.boolean(),
  supportsPickup: z.boolean(),
  supportsDelivery: z.boolean(),
  rating: z.number().min(0).max(5),
  reviewCount: z.number().int().min(0),
  openingHours: trimmedString(1, 120),
  pricing: shopPricingSchema,
  notes: z.string().trim().max(500),
});

export type ShopDocumentInput = z.infer<typeof shopDocumentSchema>;

export const paymentRecordSchema = z.object({
  orderId: trimmedString(1, 128),
  customerId: trimmedString(1, 128),
  gateway: z.enum(["razorpay", "counter"]),
  razorpayOrderId: z.string().trim().min(1).max(256).nullable(),
  razorpayPaymentId: z.string().trim().min(1).max(256).nullable(),
  razorpaySignature: z.string().trim().min(1).max(512).nullable(),
  amount: z.number().min(0),
  amountMinor: z.number().int().min(0),
  currency: currencySchema,
  status: paymentRecordStatusSchema,
  isAdvance: z.boolean(),
  failureReason: z.string().trim().max(500).nullable(),
  method: z.string().trim().max(64).nullable(),
  processedEventIds: z.array(z.string().trim().min(1).max(256)).max(100),
});

export type PaymentRecordInput = z.infer<typeof paymentRecordSchema>;

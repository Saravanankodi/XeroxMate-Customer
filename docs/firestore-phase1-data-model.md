# Firestore Phase 1 Data Model (Design)

This document defines the Phase 1 Firestore schema for the XeroxMate customer app. It is a design/spec artifact for upcoming backend phases; only `customer/*` currently exists in production code.

## Principles

- Reuse existing `customer/{uid}` collection and naming convention. Do not create `users/{uid}`.
- Firestore Admin SDK bypasses rules; server code must still enforce auth, ownership, and state transitions.
- Clients never write orders, documents, payments, shop records, or webhook events.
- Never store PDF binaries in Firestore. Store only verified R2 object metadata.
- Never trust client-submitted prices, totals, payment status, order status, file ownership, or timestamps.

## Timestamp Convention

- Firestore storage: `Timestamp` (`createdAt`, `updatedAt`, `receivedAt`, `processedAt`).
- Server writes: `FieldValue.serverTimestamp()`.
- API/frontend: ISO 8601 strings (`Timestamp.toDate().toISOString()`).
- Optional fields use `null` when absent (e.g. `processedAt`, `deliveryAddress`).

## Collections

### `customer/{uid}` (existing, preserved)

Purpose: authenticated customer profile.

| Field | Type | Notes |
|---|---|---|
| `name` | string | Customer display name. |
| `phone` | string | 10-digit normalized mobile number. |
| `email` | string | Email from auth/profile. |
| `upi` | string | UPI ID for payouts/refunds context (not used for charging). |
| `createdAt` | Timestamp | Server-set on creation. |
| `updatedAt` | Timestamp | Server-set on updates. |

#### `customer/{uid}/address/{addressId}` (existing)

Purpose: saved customer addresses.

| Field | Type | Notes |
|---|---|---|
| `label` | string | Home/Hostel/Office etc. |
| `name` | string | Recipient name. |
| `contactNumber` | string | 10-digit mobile. |
| `building` | string | Building/flat/house. |
| `street` | string | Street/road. |
| `area` | string | Area/locality. |
| `city` | string | City. |
| `pin` | string | 6-digit PIN. |
| `isDefault` | boolean | One default preferred. |
| `createdAt` | Timestamp | Server-set. |
| `updatedAt` | Timestamp | Server-set. |

#### `customer/{uid}/notification/{notificationId}` (existing)

Purpose: in-app notifications.

| Field | Type | Notes |
|---|---|---|
| `title` | string | Short title. |
| `message` | string | Message body. |
| `read` | boolean | Client may toggle to true via rule-constrained update. |
| `createdAt` | Timestamp | Server-set. |

### `shops/{shopId}`

Purpose: shop listing, availability, contact info, and server-trusted pricing.

Pricing itself lives in the `shops/{shopId}/pricingAndServices` subcollection (see
`docs/firestore-phase3-shops.md`). The `pricing.*` fields below are legacy
display values derived from that subcollection; real order pricing reads
`pricingAndServices` directly.

| Field | Type | Notes |
|---|---|---|
| `name` | string | Public shop name. |
| `address` | string | Full address. |
| `locality` | string | Search/display locality. |
| `contactPhone` | string | Shop contact number. |
| `isActive` | boolean | Must be true to accept new orders. |
| `supportsPickup` | boolean | Pickup capability. |
| `supportsDelivery` | boolean | Delivery capability. |
| `rating` | number | 0-5 average rating. |
| `reviewCount` | number | Rating count. |
| `openingHours` | string | Display hours. |
| `pricing.basePrintCostPerPage` | number | INR/page base cost (derived from A4 B/W paper). |
| `pricing.colorSurchargePerPage` | number | INR/page color surcharge (derived). |
| `pricing.duplexSurchargePerPage` | number | INR/page duplex surcharge/discount. |
| `pricing.deliveryFee` | number | INR delivery fee. |
| `pricing.minimumOrderAmount` | number | INR minimum. |
| `pricing.currency` | `"INR"` | Currency code. |
| `notes` | string | Optional operator-facing/customer note. |
| `createdAt` | Timestamp | Server-set. |
| `updatedAt` | Timestamp | Server-set. |

#### `shops/{shopId}/pricingAndServices/{doc}` (shopkeeper-managed)

Paper and service price entries: `{ isActive, itemId, name, price, serviceType,
variant, updatedAt }` where `variant` is `bw`/`color` for paper or
`binding`/`finishing` for services. See `docs/firestore-phase3-shops.md` for the
full shape and pricing rules.

#### `customer/{uid}/analysisCache/{analysisId}` (ephemeral)

Temporary per-customer document analysis used to price a document before an order
exists. Server-only (Admin SDK); not readable by clients.

| Field | Type | Notes |
|---|---|---|
| `fileKey` / `fileName` / `fileType` / `fileSize` | misc | Verified upload identity. |
| `contentHash` | string | SHA-256 of stored bytes. |
| `pageCount` | number | Detected pages. |
| `pages` | array | Per-page size/orientation. |
| `detectedPaperSizes` | string[] | Distinct detected sizes. |
| `hasMixedSizes` | boolean | Mixed size flag. |
| `source` | string | `pdf` \| `image` (legacy orders may contain `libreoffice`/`text`). |
| `renderer` | string | Renderer identifier. |
| `schemaVersion` | number | Analysis schema version. |
| `createdAt` | string | ISO timestamp. |
| `expireAt` | Timestamp | Firestore TTL field (default 24h). |

### `orders/{orderId}`

Purpose: order header and authoritative order state.

| Field | Type | Notes |
|---|---|---|
| `orderCode` | string | Human-friendly code (e.g. XM-...). |
| `customerId` | string | Owner UID; required for access control/queries. |
| `customer.uid` | string | Snapshot UID. |
| `customer.name` | string | Snapshot name. |
| `customer.phone` | string | Snapshot phone. |
| `customer.email` | string | Snapshot email. |
| `shopId` | string | Shop reference id. |
| `shop.shopId` | string | Snapshot shop id. |
| `shop.name` | string | Snapshot shop name. |
| `shop.address` | string | Snapshot shop address. |
| `shop.contactPhone` | string | Snapshot contact. |
| `fulfillmentMode` | `"pickup" \| "delivery"` | Requested fulfillment. |
| `deliveryAddress` | object \| null | Required for delivery; null for pickup. |
| `orderStatus` | OrderStatus | Server-managed status. |
| `paymentStatus` | PaymentStatus | Server-managed aggregate payment state. |
| `paymentMethod` | PaymentMethod | Requested method. |
| `pricing.printingCost` | number | INR server-calculated print total. |
| `pricing.deliveryFee` | number | INR delivery fee. |
| `pricing.wrapperFee` | number | INR wrapper fee. |
| `pricing.discount` | number | INR discount/subsidy. |
| `pricing.platformFee` | number | INR platform fee. |
| `pricing.totalAmount` | number | INR final total. |
| `pricing.currency` | `"INR"` | Currency. |
| `totalAmount` | number | Duplicate of pricing.totalAmount for indexing/display. |
| `amountPaid` | number | INR captured amount. |
| `balanceDue` | number | INR remaining due. |
| `currency` | `"INR"` | Currency. |
| `pickupPin` | string \| null | Counter pickup PIN when applicable. |
| `pickupToken` | string \| null | Optional token/QR id. |
| `customerNote` | string | Note for operator. |
| `documentCount` | number | Attached docs count. |
| `review` | object \| null | `{rating, comment, createdAt}` after eligible completion. |
| `idempotencyKey` | string | Create-order dedupe key. |
| `latestPaymentId` | string \| null | Latest payment attempt. |
| `createdAt` | Timestamp | Server-set. |
| `updatedAt` | Timestamp | Server-set. |

### `orders/{orderId}/documents/{documentId}`

Purpose: verified file metadata and print configuration per document.

| Field | Type | Notes |
|---|---|---|
| `orderId` | string | Parent order id. |
| `customerId` | string | Owner UID (denormalized for checks/rules). |
| `fileName` | string | Original/sanitized display name. |
| `fileKey` | string | R2 object key under customer prefix. |
| `fileType` | string | Verified MIME type (`application/pdf`). |
| `fileSize` | number | Verified bytes. |
| `pageCount` | number \| null | Known page count when available. |
| `settings` | object | Print settings snapshot. |
| `printCost` | number | INR server-calculated document cost (paper + services). |
| `printing` | object \| null | Paper pricing snapshot at order time (`selection`, `calculation`, `pricing`, `services`, `totalCost`). |
| `analysis` | object \| null | Rendered-document analysis snapshot (`pageCount`, `pages`, detected sizes, `source`, `renderer`). |
| `createdAt` | Timestamp | Server-set. |
| `updatedAt` | Timestamp | Server-set. |

### `payments/{paymentId}`

Purpose: payment attempts/records and reconciliation state.

| Field | Type | Notes |
|---|---|---|
| `orderId` | string | Related order. |
| `customerId` | string | Owner UID. |
| `gateway` | `"razorpay" \| "counter"` | Provider. |
| `razorpayOrderId` | string \| null | Razorpay order id. |
| `razorpayPaymentId` | string \| null | Razorpay payment id. |
| `razorpaySignature` | string \| null | Signature for audit (verification still required). |
| `amount` | number | INR rupees for record. |
| `amountMinor` | number | Minor units (paise). |
| `currency` | `"INR"` | Currency. |
| `status` | PaymentRecordStatus | Attempt state. |
| `isAdvance` | boolean | Advance/partial intent flag. |
| `failureReason` | string \| null | Failure reason/code. |
| `method` | string \| null | upi/card/cash etc. |
| `processedEventIds` | string[] | Webhook/event ids applied. |
| `createdAt` | Timestamp | Server-set. |
| `updatedAt` | Timestamp | Server-set. |

### `webhookEvents/{eventId}`

Purpose: webhook idempotency and audit trail.

| Field | Type | Notes |
|---|---|---|
| `provider` | `"razorpay"` | Provider. |
| `eventType` | string | Event name. |
| `eventId` | string | Provider event id (also doc id). |
| `orderId` | string \| null | Resolved order id. |
| `paymentId` | string \| null | Resolved payment id. |
| `status` | `"received" \| "processed" \| "ignored" \| "failed"` | Processing state. |
| `error` | string \| null | Processing error. |
| `payloadFingerprint` | string \| null | Hash/fingerprint only. |
| `receivedAt` | Timestamp | Server-set. |
| `processedAt` | Timestamp \| null | Server-set when done. |

## Status Transitions

### Order status

- `pending_payment` -> `awaiting_acceptance | payment_failed | cancelled`
- `awaiting_acceptance` -> `accepted | processing | cancelled`
- `accepted` -> `processing | cancelled`
- `processing` -> `ready_for_pickup | out_for_delivery | completed | cancelled`
- `ready_for_pickup` -> `completed | cancelled`
- `out_for_delivery` -> `completed | cancelled`
- `completed` -> (terminal)
- `cancelled` -> (terminal)
- `payment_failed` -> `pending_payment | cancelled`

Customer cancel allowed only: `pending_payment`, `awaiting_acceptance`, `payment_failed`.

### Payment status (aggregate)

- `not_required` -> (terminal)
- `pending` -> `authorized | captured | partially_paid | failed`
- `authorized` -> `captured | partially_paid | failed | refunded`
- `captured` -> `refunded`
- `partially_paid` -> `captured | partially_paid | failed | refunded`
- `failed` -> `pending` (retry)
- `refunded` -> (terminal)

## Indexes (Phase 1)

- `orders`: `customerId ASC, createdAt DESC` (my orders list)
- `orders`: `customerId ASC, orderStatus ASC, createdAt DESC` (filtered list)
- `orders`: `shopId ASC, createdAt DESC` (shop-side/admin queries later)
- `payments`: `orderId ASC, createdAt DESC` (payment history by order)
- `payments`: `customerId ASC, createdAt DESC` (customer payment history/audit)
- `shops`: `isActive ASC, name ASC` (active shop listing)

## Security Rules (Phase 1)

- `customer/*`: preserved existing owner-read / server-write model.
- `shops`: server-only read/write via API/Admin SDK (`allow read/write: if false`).
- `orders` + `documents`: owner read only; no client create/update/delete.
- `payments`: owner read only; no client writes.
- `webhookEvents`: no client access.

Rules are defense-in-depth only. Route handlers/services must still verify session, ownership, input, pricing, and transitions.
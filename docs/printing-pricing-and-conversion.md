# Printing: pricing, analysis, and Office conversion

This document covers how online printing is analyzed, priced, and persisted.

## Flow overview

1. **Upload** - the browser uploads the file to R2 under the customer's prefix and
   verifies it with the server (`/api/uploads/*`).
2. **Analyze** (`POST /api/printing/analyze`) - the server verifies the upload,
   renders it to a canonical PDF when needed, detects the page count and page
   sizes, and stores an ephemeral analysis in `customer/{uid}/analysisCache`.
3. **Shop selection** (`/order/store`) - once a shop is chosen, the browser calls
   `POST /api/printing/calculate` for each document with the selected shop and
   print settings. The server returns a full estimate (paper + services).
4. **Order** (`POST /api/orders`) - the server **re-computes everything** from the
   selected shop's `pricingAndServices`. Client-submitted prices are ignored. The
   analysis and pricing are snapshotted onto `orders/{orderId}/documents`.

## Pricing source: `shops/{shopId}/pricingAndServices`

Prices are shop-owned. There is no global `paperPrices` collection.

Each document is one price entry:

```jsonc
// paper (per sheet, by size + colour)
{ "isActive": true, "itemId": "a4", "name": "A4 Paper",
  "price": "0.75", "serviceType": "A4 Paper - B/W", "variant": "bw", "updatedAt": ... }

// binding (flat per copy)
{ "isActive": true, "itemId": "spiral", "name": "Spiral Binding",
  "price": 20, "serviceType": "Spiral Binding", "variant": "binding", "updatedAt": ... }

// finishing (flat per copy)
{ "isActive": false, "itemId": "lamination", "name": "Lamination",
  "price": "0", "serviceType": "Lamination", "unit": "page", "variant": "finishing", "updatedAt": ... }
```

Rules (`server/shop/pricing-repository.ts`):

- `price` may be a number or numeric string. Invalid/negative prices are treated
  as unconfigured.
- Only `isActive === true` entries are used; inactive entries are never charged.
- **Paper** is matched by paper size (`itemId`/`name`/`serviceType`) and colour mode
  (`variant` `bw`/`color`). If the requested colour is missing, it falls back to
  the B/W price, then to any entry for that size. No match -> `PAPER_PRICE_NOT_CONFIGURED`.
- **Services** are matched by `variant` (`binding`/`finishing`) and the selected
  label (against `itemId`/`name`/`serviceType`). Labels starting with "no" are
  ignored.
- Binding and finishing are **always flat per copy** (`price * copies`). The `unit`
  field is ignored.
- Each resolved price records a `priceId` and `version` (from `updatedAt`) for the
  order snapshot.

Pricing config is cached in memory per shop for `SHOP_PRICING_CACHE_TTL_MS`
(default 30s, `0` disables).

## Analysis cache

Analysis is stored in `customer/{uid}/analysisCache/{analysisId}` with an
`expireAt` TTL (default 24h, `ANALYSIS_CACHE_TTL_MS`). It is server-only.

- The analysis id is deterministic from `(uid, contentHash, fileKey)`.
- If a calculation finds the cache entry missing/expired, it transparently
  re-downloads the upload and re-analyzes it (both `/analyze` and `/calculate`
  support this).
- The final analysis is snapshotted into `orders/{orderId}/documents.analysis`,
  so orders keep a stable page breakdown after the cache expires.
- Enable a Firestore TTL policy on the `expireAt` field so old entries are cleaned
  up automatically (Firestore also ignores expired-but-not-yet-deleted docs at
  read time via the app's own expiry check).

## Office conversion (Vercel-compatible)

LibreOffice cannot run inside Vercel serverless functions, so Office documents
(`.doc`, `.docx`, `.ppt`, `.pptx`, `.xls`, `.xlsx`) are converted by a separate,
self-hosted container: `services/office-converter` (see its README).

`server/printing/document-renderer.ts`:

- PDFs pass through unchanged; images use `sharp`; plain text uses `pdf-lib`.
- Office files are POSTed to `OFFICE_CONVERTER_URL`/`convert` with the raw bytes
  plus `X-File-Name`/`X-File-Type` and an optional `Authorization: Bearer` token.
- Configure `OFFICE_CONVERTER_URL`, `OFFICE_CONVERTER_TOKEN`, and
  `OFFICE_CONVERTER_TIMEOUT_MS`.

Error codes returned to the client include `LIBREOFFICE_UNAVAILABLE`,
`CONVERSION_TIMEOUT`, and `CONVERSION_FAILED`.

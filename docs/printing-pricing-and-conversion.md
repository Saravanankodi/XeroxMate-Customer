# Printing: pricing and analysis

This document covers how online printing is analyzed, priced, and persisted.
Uploads are limited to PDF, JPG/JPEG, PNG, and WebP files.

## Flow overview

1. **Upload** - the browser uploads the file to R2 under the customer's prefix and
   verifies it with the server (`/api/uploads/*`).
2. **Analyze** (`POST /api/printing/analyze`) - the server verifies the upload,
   converts images to a canonical PDF, detects the page count and page sizes,
   and returns a deterministic analysis id derived from the verified bytes.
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

## Document analysis

Analyses are **not persisted**. Every `/analyze`, `/calculate`, and order
creation re-verifies the upload, downloads it, and re-runs the analysis. This
trades repeated R2 downloads and PDF analysis for zero analysis storage.

- The analysis id is deterministic from `(uid, contentHash, fileKey)` and is
  recomputed from the actual stored bytes.
- `/calculate` and order creation reject a client-supplied `analysisId` that no
  longer matches the upload (`ANALYSIS_MISMATCH`); the client must re-upload.
- The final analysis is snapshotted into `orders/{orderId}/documents.analysis`,
  so completed orders keep a stable page breakdown without re-analysis.
- No Firestore TTL policy or `ANALYSIS_CACHE_TTL_MS` setting is required.
- Existing `customer/{uid}/analysisCache` documents are no longer read; remove
  them separately if the collection should be cleaned up.

## Rendering

`server/printing/document-renderer.ts`:

- PDFs pass through unchanged and keep their exact page count.
- JPG, PNG, and WebP images use `sharp` and render as a single page.
- Unsupported file types return `UNSUPPORTED_DOCUMENT_TYPE`.

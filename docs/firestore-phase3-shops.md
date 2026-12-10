# Phase 3 - Firestore Shops (real shopkeeper schema)

## What changed
- Shop listing/details now come from Firestore `shops/{shopId}` via:
  - `GET /api/shops` (active/approved shops only)
  - `GET /api/shops/[shopId]` (active/approved shop only)
- Store selection UI (`/order/store`) fetches real shop data and shows loading/empty/error states.
- No seed script used; reads existing shopkeeper-created shop documents.

## Expected Firestore shape (as created by shopkeeper app)
Top-level `shops/{shopId}` (example fields used):
- `shopInfo`: `{ name, phone, email, ownerName, ... }`
- `address`: `{ line1, area, city, state, pincode, country }`
- `fulfillment`: `{ pickup, delivery, deliveryFee, deliveryEta, deliveryAreas, freeAbove }`
- `openingHours`: `{ formDay/fromDay, toDay, openingTime, CloseTime/closeTime }`
- `profilStatus` / `profileStatus`: `"completed"`
- `verificationStatus`: `"approved"`
- `createdAt`, `updatedAt`

Subcollection (read when present):
- `shops/{shopId}/pricingAndServices/{doc}` - the shop's paper and service catalogue.

Each document is one price entry:
- Paper: `{ isActive, itemId: "a4" | "a3" | "a5" | "letter" | "legal", name, price, serviceType, variant: "bw" | "color", updatedAt }`
- Binding: `{ isActive, itemId, name, price, serviceType, variant: "binding", updatedAt }`
- Finishing: `{ isActive, itemId, name, price, serviceType, variant: "finishing", updatedAt }`

`price` may be a number or numeric string. Only `isActive` entries with a valid
non-negative price are used. Inactive entries are never charged. See
`server/shop/pricing-repository.ts`.

## Pricing model
- Paper price is per sheet, chosen by paper size + colour mode (`bw`/`color`).
- Binding and finishing are flat charges per copy (the `unit` field is ignored).
- A selection of "No binding"/"No extra service" costs 0.
- Final prices are always re-resolved server-side from the selected shop at order
  creation; client-submitted prices are never trusted.

## Active-shop rule (server)
A shop is listed when:
- `profilStatus/profileStatus == "completed"` AND `verificationStatus == "approved"`
- (also supports legacy `isActive == true`)

## Normalized API fields (returned by `/api/shops`)
Includes: `id`, `name`, `address`, `locality`, `contactPhone`, `isActive/open`, `fulfillment`, `openingHours`, `printCost`, `pricing{basePrintCostPerPage,colorSurchargePerPage,duplexSurchargePerPage,deliveryFee,minimumOrderAmount,currency}`, `rating/reviewCount`, timestamps.

The legacy `pricing` fields are **derived** from `pricingAndServices` (A4 B/W as the
base per-page rate, colour difference as the surcharge) so existing UI keeps working.
Real order pricing always uses `pricingAndServices` directly.

## Notes / follow-ups
- `distance` is not in shop docs yet; API returns `"Nearby"` placeholder.
- Firestore rules added in Phase 1 allow public reads only when `resource.data.isActive == true`; server routes use Admin SDK (rules bypassed). If you later switch to client reads, update rules to match `profilStatus/verificationStatus` (or add `isActive`).
- `data/store-types.ts` still contains old sample data but is no longer imported by runtime order flow. Remove after full migration confidence.
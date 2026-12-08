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

Subcollections (read when present):
- `shops/{shopId}/pricing/{doc}` - pricing details (base per-page / service pricing)
- `shops/{shopId}/service/{doc}` or `shops/{shopId}/services/{doc}` - service pricing/details

## Active-shop rule (server)
A shop is listed when:
- `profilStatus/profileStatus == "completed"` AND `verificationStatus == "approved"`
- (also supports legacy `isActive == true`)

## Normalized API fields (returned by `/api/shops`)
Includes: `id`, `name`, `address`, `locality`, `contactPhone`, `isActive/open`, `fulfillment`, `openingHours`, `printCost`, `pricing{basePrintCostPerPage,colorSurchargePerPage,duplexSurchargePerPage,deliveryFee,minimumOrderAmount,currency}`, `rating/reviewCount`, timestamps.

## Notes / follow-ups
- `distance` is not in shop docs yet; API returns `"Nearby"` placeholder.
- Pricing key names in `pricing`/`service` subcollections can vary; repository picks common per-page keys and falls back safely. If your exact key names differ, align `server/shop/shop-repository.ts` key candidates.
- Firestore rules added in Phase 1 allow public reads only when `resource.data.isActive == true`; server routes use Admin SDK (rules bypassed). If you later switch to client reads, update rules to match `profilStatus/verificationStatus` (or add `isActive`).
- `data/store-types.ts` still contains old sample data but is no longer imported by runtime order flow. Remove after full migration confidence.
# Phase 0 — Order & Inventory Integrity

Part of `2026-12-15_UNIFIED_ADMIN_AND_INFLUENCER_APPLICATIONS_PLAN.md`. Fixes defects D1, D3–D9 from §0.3 of that plan.

---

## 1. What changed and why

| Defect | Fix |
|---|---|
| D1 Products with no storefront defaulted to Dream Moto | `resolveStoresFromRow` no longer invents a store. `ProductEntity.store` / `CategoryEntity.store` (and cart, wishlist, review, search, low-stock summaries) are now `StoreSlug \| null`. |
| D3 Coupons were never applied at checkout | Checkout validates the coupon with the same rules as `/api/coupons/validate` (`src/utils/coupon.ts`), applies the discount to the orders of the storefronts it covers (split pro-rata across a multi-store checkout), claims one use atomically, and writes a `CouponRedemption` per order. |
| D4 ONLINE orders marked PAID with no gateway | All new orders start `paymentStatus: PENDING`. An admin (or a future payment webhook) marks them PAID. |
| D5 Silent fallback to another brand | If `originStore` is sent, the product must be **purchasable** there (Active, assigned to the store, category Active + visible + assigned to the store), otherwise 400. Legacy clients sending no origin get the first storefront where the product is purchasable. |
| D6 Admin cancel did not restock | Admin `PATCH /api/admin/orders/:id/status` with `CANCELLED` uses the same cancel-and-restock path as customer cancel. Cancellation is conditional (exactly once), cancelled orders cannot be reopened, and delivered orders cannot be cancelled (refunds come in Phase 3). |
| D7 Product vs variant stock drift | New `InventoryService` is the only writer of stock. For products with variants, `Product.stock` is recomputed as Σ variant stock in the same transaction instead of being decremented separately. A quick stock update without `variantId` on a product with variants is rejected. |
| D8 Analytics counted products by legacy `store` | Low-stock and product counts filter on `stores[]`. |
| D9 Hard-coded shipping fees | Fees come from `StoreSettings` (`freeShippingThreshold`, `standardShippingFee`). The per-store defaults (same as the seed) are used only when a store has no settings row. |

New, supporting the above:
- **`InventoryMovement` ledger**: one row per stock change (ORDER, ORDER_CANCEL, ADMIN_ADJUST, …) with delta, balance after, origin store, order and admin.
- **`OrderStatusEvent` history**: placement, every admin status change and every cancellation, with actor and admin.

## 2. Database

Migration: `prisma/migrations/20261215100000_phase0_inventory_ledger_coupons_order_history/`.
All changes are additive: 3 new tables, 2 enums, and a nullable `orders.couponId`. Backfills:
- `orders.couponId` is linked from the existing `couponCode`.
- One `SYSTEM` history event per existing order, recording its current status.

Deploy:
```bash
# 1. Snapshot first: create a Neon branch of production.
# 2. Apply
pnpm exec prisma migrate deploy
pnpm exec prisma generate
```

## 3. API changes

| Endpoint | Change |
|---|---|
| `POST /api/orders` | Applies `couponCode` (response `discount`, `total`, `couponCode` reflect it). Rejects products not sold on `originStore`. `paymentStatus` is always `PENDING`. |
| `PATCH /api/admin/orders/:id/status` | New optional `cancelReason`. `CANCELLED` restocks. Reopening a cancelled order → 400. Cancelling a delivered order → 400. |
| `GET /api/admin/orders/:id` | New `statusHistory[]` (`fromStatus`, `toStatus`, `actor`, `adminName`, `note`, `createdAt`). |
| `PATCH /api/admin/products/:id/stock` | Requires `variantId` when the product has variants. |
| `GET /api/admin/inventory/movements` | **New.** `?productId=&orderId=&reason=&page=&limit=`. Stock ledger, newest first. |
| Cart / wishlist / review / search responses | `store` can be `null` for unassigned products. Cart item products gain `stores[]`, and `?store=` filtering now includes products shared with that store. |

## 4. Behaviour notes for the frontend
- Storefront checkouts should always send `originStore` (Moto/Decore already know `STORE_SLUG`).
- The checkout success screen should show the server's `discount` and `total`, not a client-computed value.
- The admin order page can show `statusHistory` as a timeline and send `cancelReason`.
- Coupon usage is not given back when an order is cancelled (a one-use coupon stays used). Revisit with refunds in Phase 3.

## 5. Verification
- `pnpm exec tsc --noEmit` ✔, `pnpm run lint` ✔
- E2E: `test/orders-inventory-integrity.e2e-spec.ts` (new) plus the existing suite. Run with `pnpm docker:test:up && pnpm test:e2e`.

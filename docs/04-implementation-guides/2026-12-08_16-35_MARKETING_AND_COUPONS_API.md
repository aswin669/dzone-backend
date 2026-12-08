# Marketing (Banners, Flash Sales, Limited Deals) & Coupons API

## 1. Microservice Conversion Notes

- Added `CouponType` (`PERCENTAGE`, `FIXED`) and models `Coupon`, `Banner`, `FlashSale`, `LimitedDeal` in `prisma/schema.prisma` using `@default(cuid())` and `StoreType`.
- Added `limitedDeals LimitedDeal[]` relation on `Product`.
- Public marketing endpoints automatically filter by `isActive: true` and active date/time windows (`startsAt`/`endsAt`, `startTime`/`endTime`, `endTime`).
- `POST /api/coupons/validate` normalizes `code` to uppercase, checks `isActive`, `store` scope, `expiryDate`, `usageLimit`, and `minOrder`, and caps percentage/fixed discount by `maxDiscount` and `subtotal`.

---

## 2. Exact Project Code Changes

- **Prisma**: `prisma/schema.prisma`
- **Domain**:
  - `src/domain/types/marketing.ts`
  - `src/domain/repositories/IMarketingRepository.ts`, `ICouponRepository.ts`
  - `src/domain/services/IMarketingService.ts`, `ICouponService.ts`
- **Infrastructure**:
  - `src/infrastructure/repositories/marketing.ts`, `coupon.ts`
  - `src/infrastructure/di.ts`
- **Routes**:
  - Public: `src/routes/storefront/marketing/*`, `src/routes/storefront/coupons/*`
  - Admin: `src/routes/admin/marketing/{dto,bannersController,flashSalesController,dealsController,couponsController}.ts`

---

## 3. Route Details

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/marketing/banners` | Public | Active banners within schedule (`?store=`) |
| `GET` | `/api/marketing/flash-sales` | Public | Active flash sales + populated active products (`?store=`) |
| `GET` | `/api/marketing/deals` | Public | Active limited deals + product summary (`?store=`) |
| `POST` | `/api/coupons/validate` | Public | Validate coupon code for store + subtotal |
| `GET` / `POST` / `PATCH /:id` / `DELETE /:id` | `/api/admin/banners` | Admin JWT | Manage banners |
| `GET` / `POST` / `PATCH /:id` / `DELETE /:id` | `/api/admin/flash-sales` | Admin JWT | Manage flash sales |
| `GET` / `POST` / `PATCH /:id` / `DELETE /:id` | `/api/admin/deals` | Admin JWT | Manage limited deals |
| `GET` / `POST` / `PATCH /:id` / `DELETE /:id` | `/api/admin/coupons` | Admin JWT | Manage coupons |

---

## 4. Adoption & Verification Checklist

- [x] `test/marketing-and-coupons.e2e-spec.ts` added
- [x] `docs/API_REFERENCE.md` updated with cURL & JSON examples
- Run:
  ```bash
  pnpm exec tsc --noEmit
  pnpm run lint
  pnpm docker:test:up
  pnpm test:e2e -- test/marketing-and-coupons.e2e-spec.ts
  ```

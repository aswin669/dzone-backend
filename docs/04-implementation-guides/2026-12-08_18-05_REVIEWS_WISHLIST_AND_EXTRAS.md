# Product Reviews, Wishlist & Storefront/Admin Extras

## 1. Microservice Conversion Notes

- **Reviews**: `Review` (`PENDING` | `APPROVED` | `REJECTED`). Moderating or deleting a review runs inside `runTransaction(...)` and recalculates `Product.rating` and `Product.ratingCount` from `APPROVED` reviews.
- **Wishlist**: `WishlistItem` with `@@unique([userId, productId])`; supports toggle, guest `localStorage` sync (`createMany({ skipDuplicates: true })`), and store-filtered active product listing.
- **Extras**:
  - `GET /api/admin/analytics/overview` aggregates non-cancelled order revenue, order count, customer count, low-stock count, and daily revenue series.
  - `GET /api/admin/orders/export` is registered **before** `GET /api/admin/orders/:id` and streams CSV (`text/csv`).
  - `POST /api/contact` + `GET`/`PATCH /api/admin/contacts` manage public contact inquiries.

---

## 2. Exact Project Code Changes

- **Prisma**: `prisma/schema.prisma` (`ReviewStatus`, `Review`, `WishlistItem`, `ContactStatus`, `ContactInquiry`)
- **Domain**: `src/domain/types/{review,wishlist,extras}.ts`, `src/domain/repositories/{IReviewRepository,IWishlistRepository,IAnalyticsRepository,IContactRepository}.ts`, `src/domain/services/{IReviewService,IWishlistService,IExtrasService}.ts`
- **Infrastructure**: `src/infrastructure/repositories/{review,wishlist,analytics,contact}.ts`, `src/infrastructure/di.ts`
- **Routes**:
  - `src/routes/storefront/{reviews,wishlist,contact}/*`
  - `src/routes/admin/{reviews,analytics,contacts}/*`
  - Added `GET /export` in `src/routes/admin/orders/controller.ts`

---

## 3. Route Details

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/products/:productId/reviews` | Public | List approved product reviews |
| `POST` | `/api/products/:productId/reviews` | Optional JWT | Submit review (`PENDING`) |
| `GET` | `/api/reviews/featured` | Public | Featured approved reviews |
| `GET` / `PATCH /:id` / `DELETE /:id` | `/api/admin/reviews` | Admin (`reviews_moderate`) | Moderate/delete reviews & sync rating |
| `GET` / `POST /toggle` / `POST /sync` / `DELETE /:productId` | `/api/wishlist` | Customer JWT | Manage customer wishlist |
| `GET` | `/api/admin/analytics/overview` | Admin JWT | Revenue, order, & low-stock metrics |
| `GET` | `/api/admin/orders/export` | Admin (`orders`) | Export orders CSV |
| `POST` | `/api/contact` | Public | Submit contact inquiry |
| `GET` / `PATCH /:id` | `/api/admin/contacts` | Admin JWT | List & update contact inquiries |

---

## 4. Adoption & Verification Checklist

- [x] `test/reviews-wishlist-extras.e2e-spec.ts` added
- [x] `docs/API_REFERENCE.md` updated
- Run:
  ```bash
  pnpm exec tsc --noEmit
  pnpm run lint
  pnpm docker:test:up
  pnpm test:e2e -- test/reviews-wishlist-extras.e2e-spec.ts
  ```

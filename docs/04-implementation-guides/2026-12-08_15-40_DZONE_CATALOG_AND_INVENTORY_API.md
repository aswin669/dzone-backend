# D-Zone Catalog, Inventory & Storefront API Implementation Guide

## 1. Microservice Conversion Notes

### Pattern & Layering
This service follows the layered architecture:
- `src/domain/types/catalog.ts` & `src/domain/repositories/*` & `src/domain/services/*`: Pure TypeScript contracts and shared entity/DTO shapes.
- `src/infrastructure/repositories/*` & `src/services/*`: Concrete Prisma/PostgreSQL and local disk storage implementations.
- `src/infrastructure/di.ts`: Central dependency injection container attached to `fastify.di`.
- `src/routes/admin/*` & `src/routes/storefront/*`: Feature-level `dto.ts` (Zod), `schema.ts` (Fastify JSON schema), `service.ts` (orchestration), `controller.ts` (HTTP + auth), and `index.ts`.

### Required Dependencies & Config Keys
- `DATABASE_URL`: PostgreSQL connection string
- `JWT_SECRET`: Secret used by `@fastify/jwt` for `/api/admin/*` authentication
- `UPLOAD_DIR`: Directory for local media uploads (default: `uploads`)
- `PUBLIC_BASE_URL`: Public origin used to build returned upload URLs (e.g. `http://localhost:4000`)
- `CORS_ORIGIN`: Allowed CORS origin(s)

---

## 2. Exact Project Code Changes

- **Schema & Seed**:
  - `prisma/schema.prisma`: `StoreType` (`dream-moto`, `dream-decore`), `CategoryStatus`, `ProductStatus`, `UserRole`, `User`, `Category`, `Product`, `ProductVariant`.
  - `prisma/seed.ts`: Upserts default admin user (`admin@dzone.local`).
- **Domain**:
  - `src/domain/types/catalog.ts`
  - `src/domain/repositories/ICategoryRepository.ts`, `IProductRepository.ts`, `IUserRepository.ts`
  - `src/domain/services/IAdminCategoryService.ts`, `IAdminProductService.ts`, `IStorefrontCategoryService.ts`, `IStorefrontProductService.ts`, `IMediaStorageService.ts`, `IAuthService.ts`
- **Infrastructure & Middleware**:
  - `src/infrastructure/prisma.ts`, `src/infrastructure/di.ts`
  - `src/infrastructure/repositories/category.ts`, `product.ts`, `user.ts`
  - `src/services/LocalMediaStorageService.ts`
  - `src/middleware/auth.ts` (`requireAdmin` JWT + `ADMIN` role guard)
  - `src/utils/errors.ts`, `src/utils/store.ts`, `src/utils/transaction.ts`
- **Routes**:
  - Admin: `src/routes/admin/auth/*`, `categories/*`, `products/*`, `inventory/*`, `upload/*`
  - Storefront: `src/routes/storefront/categories/*`, `products/*`

---

## 3. Route Details

### Admin Routes (`/api/admin/*` — Protected: Bearer JWT + `ADMIN` role)
| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/admin/auth/login` | Authenticate admin and return `{ accessToken, user }` |
| `GET` | `/api/admin/categories` | List categories (`?store=&status=&search=`) with `productCount` |
| `GET` | `/api/admin/categories/:id` | Get single category |
| `POST` | `/api/admin/categories` | Create category |
| `PUT` / `PATCH` | `/api/admin/categories/:id` | Update category |
| `PATCH` | `/api/admin/categories/:id/status` | Toggle `Active` / `Inactive` |
| `DELETE` | `/api/admin/categories/:id` | Delete category (`409` if products exist) |
| `GET` | `/api/admin/products` | List products (`?store=&categoryId=&status=&isFeatured=&lowStock=&search=&page=&limit=`) |
| `GET` | `/api/admin/products/:id` | Get product + variants |
| `POST` | `/api/admin/products` | Create product + variants transactionally |
| `PUT` / `PATCH` | `/api/admin/products/:id` | Update product + sync variants transactionally |
| `PATCH` | `/api/admin/products/:id/status` | Update `status` and/or `isFeatured` |
| `PATCH` | `/api/admin/products/:id/stock` | Quick stock update for product or `variantId` |
| `GET` | `/api/admin/inventory/low-stock` | List products/variants at or below threshold (`?limit=5&store=`) |
| `DELETE` | `/api/admin/products/:id` | Delete product (cascades variants) |
| `POST` | `/api/admin/upload` | Multipart image upload (field `file`), returns `{ url, filename, mimeType, size }` |

### Storefront Routes (`/api/*` — Public)
| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/categories` | List `Active` categories (`?store=dream-moto\|dream-decore`) with active product counts |
| `GET` | `/api/categories/:slug` | Get active category by slug (`?store=`) |
| `GET` | `/api/products` | List `Active` products with `store`, `category`, `subcategory`, `search`, `minPrice`, `maxPrice`, `isFeatured`, `isBestseller`, `sort`, `page`, `limit` |
| `GET` | `/api/products/bestsellers` | Cross-store bestsellers (`?store=&limit=`) |
| `GET` | `/api/products/:idOrSlug` | Single active product + gallery + specs + variants |
| `POST` | `/api/products/check-stock` | Validate cart/wishlist array `[{ productId, size, color, qty }]` |

---

## 4. Quick Frontend Integration Notes

1. **Response Envelope**:
   - Success: `{ status: "success", data: ..., meta?: { page, limit, total, totalPages } }`
   - Error: `{ status: "error", code: "...", message: "...", details?: ... }`
2. **Store Enum**:
   - Always send `"dream-moto"` or `"dream-decore"` for `store`.
3. **Admin Auth Header**:
   - Call `POST /api/admin/auth/login` with `{ email, password }`, then attach `Authorization: Bearer <accessToken>` on all `/api/admin/*` requests.
4. **Media Upload Flow**:
   - Upload images first via `POST /api/admin/upload` (`FormData` with field `"file"`), then store `res.data.url` in `category.image`, `product.image`, or `product.gallery`.
5. **Variant Stock & Checkout Validation**:
   - When creating/updating a product with `variants`, `product.stock` is automatically computed as the sum of variant stocks.
   - Before checkout, `POST /api/products/check-stock` with `[{ productId, size, color, qty }]` and check `data.allAvailable` and each item's `available` / `availableStock`.

---

## 5. Adoption & Verification Checklist

- [x] Domain contracts in `src/domain/repositories/*` & `src/domain/services/*`
- [x] Prisma repositories & DI wiring in `src/infrastructure/*`
- [x] Route folders with `dto.ts`, `schema.ts`, `service.ts`, `controller.ts`, `index.ts`
- [x] E2E specs:
  - `test/admin-categories.e2e-spec.ts`
  - `test/admin-products.e2e-spec.ts`
  - `test/admin-upload.e2e-spec.ts`
  - `test/storefront-catalog.e2e-spec.ts`
- Run checks:
  ```bash
  pnpm exec tsc --noEmit
  pnpm run lint
  pnpm docker:test:up
  pnpm test:e2e
  ```

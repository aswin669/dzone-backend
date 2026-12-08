# Unified Customer Orders & Multi-Store Auto-Split Checkout

## 1. Microservice Conversion Notes

- All primary keys and foreign keys across `User`, `Category`, `Product`, `ProductVariant`, `Order`, and `OrderItem` use `cuid()` (`String @id @default(cuid())`).
- Storefront `GET /api/orders/my` accepts optional `?store=` (`dream-moto` | `dream-decore`, also normalizing `DREAM_MOTO` | `DREAM_DECORE`).
- Checkout `POST /api/orders` runs inside `runTransaction(...)`:
  - Validates active product & variant availability and atomically decrements stock (`stock >= qty`).
  - Groups items by `product.store`.
  - Generates a shared `checkoutId` (`CHK-...`) and creates one `Order` per store (`DM-...` or `DD-...`) with store-specific shipping rules (`dream-moto`: free >= 999 else 99; `dream-decore`: free >= 2499 else 199).

---

## 2. Exact Project Code Changes

- **Prisma**: `prisma/schema.prisma` — switched all IDs to `@default(cuid())`, added `PaymentMethod`, `PaymentStatus`, `OrderStatus`, `Order`, `OrderItem`.
- **Domain**:
  - `src/domain/types/order.ts`
  - `src/domain/repositories/IOrderRepository.ts`, `IUserRepository.ts`, `IProductRepository.ts`
  - `src/domain/services/IOrderService.ts`, `ICustomerAuthService.ts`
- **Infrastructure & Middleware**:
  - `src/infrastructure/repositories/order.ts`, `user.ts`, `product.ts`
  - `src/infrastructure/di.ts`
  - `src/middleware/auth.ts` (`requireAuth`, `optionalAuth`, `requireAdmin`)
- **Routes**:
  - `src/routes/storefront/auth/*` (`POST /api/auth/register`, `POST /api/auth/login`)
  - `src/routes/storefront/orders/*` (`POST /api/orders`, `GET /api/orders/my`, `GET /api/orders/:id`)
  - `src/routes/admin/orders/*` (`GET /api/admin/orders`, `PATCH /api/admin/orders/:id/status`)
  - Updated DTO ID validators from `.uuid()` to `.cuid()` in `admin/categories/dto.ts`, `admin/products/dto.ts`, `storefront/products/dto.ts`.

---

## 3. Route Details

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/auth/register` | Public | Register customer (`USER`) and return JWT |
| `POST` | `/api/auth/login` | Public | Login customer/admin and return JWT |
| `POST` | `/api/orders` | Optional JWT | Place order (auto-splits multi-store carts by `checkoutId`) |
| `GET` | `/api/orders/my` | Required JWT | List logged-in customer's orders (`?store=` optional) |
| `GET` | `/api/orders/:id` | Required JWT | Get single order owned by logged-in customer |
| `GET` | `/api/admin/orders` | Admin JWT | List orders with store/status/search filters |
| `PATCH` | `/api/admin/orders/:id/status` | Admin JWT | Update `orderStatus` / `paymentStatus` |

---

## 4. Adoption & Verification Checklist

- [x] `prisma/schema.prisma` uses `cuid()` for all models
- [x] `test/storefront-orders.e2e-spec.ts` covers `401`, multi-store auto-split, stock decrement, `?store=` filtering, and admin status update
- [x] `docs/API_REFERENCE.md` updated with new endpoints & cURL examples
- Run:
  ```bash
  pnpm exec tsc --noEmit
  pnpm run lint
  pnpm docker:test:up
  pnpm test:e2e -- test/storefront-orders.e2e-spec.ts
  ```

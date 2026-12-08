# Server-Side Cart Persistence (`/api/cart`)

## 1. Microservice Conversion Notes

- Added `Cart` (`userId` unique or `guestId` unique for `x-cart-id` header) and `CartItem` (`productId`, `size`, `color`, `qty`) in `prisma/schema.prisma`.
- Cart endpoints accept either `Authorization: Bearer <CUSTOMER_TOKEN>` or `x-cart-id: <GUEST_UUID>`.
- All cart mutations (`addItem`, `updateItemQty`, `removeItem`, `clearCart`, `mergeCart`) run inside `runTransaction(..., tx)`.
- `POST /api/orders` automatically clears the customer's (or `x-cart-id` guest's) cart inside the checkout transaction.

---

## 2. Exact Project Code Changes

- **Prisma**: `prisma/schema.prisma`, `prisma/migrations/20261209021500_add_cart/migration.sql`
- **Domain**: `src/domain/types/cart.ts`, `src/domain/repositories/ICartRepository.ts`, `src/domain/services/ICartService.ts`
- **Infrastructure**: `src/infrastructure/repositories/cart.ts`, `src/infrastructure/di.ts`
- **Routes**:
  - `src/routes/storefront/cart/{dto,service,controller,index}.ts`
  - Extended `src/routes/storefront/orders/{service,controller}.ts` to clear cart on checkout

---

## 3. Route Details

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/cart` | Optional JWT / `x-cart-id` | Fetch cart items, live stock, subtotal, and storeSubtotals |
| `POST` | `/api/cart/items` | Optional JWT / `x-cart-id` | Add item (validates variant/product stock) |
| `PATCH` | `/api/cart/items/:itemId` | Optional JWT / `x-cart-id` | Update quantity (removes if `qty <= 0`) |
| `DELETE` | `/api/cart/items/:itemId` | Optional JWT / `x-cart-id` | Remove single item |
| `DELETE` | `/api/cart` | Optional JWT / `x-cart-id` | Clear cart |
| `POST` | `/api/cart/merge` | Required JWT | Merge `x-cart-id` / `localStorage` items into customer cart |

---

## 4. Adoption & Verification Checklist

- [x] `test/storefront-cart.e2e-spec.ts` added
- [x] `docs/API_REFERENCE.md` updated
- Run:
  ```bash
  pnpm exec tsc --noEmit
  pnpm run lint
  pnpm docker:test:up
  pnpm test:e2e -- test/storefront-cart.e2e-spec.ts
  ```

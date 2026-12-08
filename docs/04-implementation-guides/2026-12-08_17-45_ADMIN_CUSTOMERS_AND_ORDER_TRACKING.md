# Admin Customers Directory & Order Tracking/Cancellation

## 1. Microservice Conversion Notes

- **Customers Directory**: `User` extended with `CustomerStatus` (`ACTIVE` | `BLOCKED`), `tag`, and `notes`. Admin endpoints aggregate `ordersCount`, `totalSpent` (excluding `CANCELLED`), `isRepeat`, `lastOrderDate`, and default address `city`/`state`.
- **Order Tracking & Cancellation**: `Order` extended with `courier`, `awb`, `currentStage`, `trackingStages`, `cancelReason`, and `cancelledAt`. `PATCH /api/orders/:id/cancel` validates cancellable status (`PENDING`, `CONFIRMED`, `PROCESSING`) and restores variant + product stock inside `runTransaction(...)`.
- `GET /api/orders/track/:orderNumber` is registered before `GET /api/orders/:id` in `src/routes/storefront/orders/controller.ts`.

---

## 2. Exact Project Code Changes

- **Prisma**: `prisma/schema.prisma` (`CustomerStatus`, `User`, `Order`)
- **Domain**:
  - `src/domain/types/customer.ts`, `src/domain/repositories/IAdminCustomerRepository.ts`, `src/domain/services/IAdminCustomerService.ts`
  - Extended `src/domain/types/order.ts`, `IOrderRepository.ts`, `IProductRepository.ts`, `IOrderService.ts`
- **Infrastructure**:
  - `src/infrastructure/repositories/adminCustomer.ts`
  - Extended `src/infrastructure/repositories/order.ts`, `product.ts`
  - `src/infrastructure/di.ts`
- **Routes**:
  - `src/routes/admin/customers/{dto,service,controller,index}.ts`
  - Extended `src/routes/storefront/orders/{dto,service,controller}.ts`
  - Extended `src/routes/admin/orders/{dto,controller}.ts`

---

## 3. Route Details

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/admin/customers` | Admin (`customers`) | List customers + order stats |
| `GET` | `/api/admin/customers/:id` | Admin (`customers`) | Customer detail + addresses + orders |
| `PATCH` | `/api/admin/customers/:id` | Admin (`customers`) | Update `status`, `tag`, `notes` |
| `GET` | `/api/orders/track/:orderNumber` | Public | Track order by `orderNumber` |
| `PATCH` | `/api/orders/:id/cancel` | Customer JWT | Cancel order & restore stock |
| `GET` | `/api/admin/orders/:id` | Admin (`orders`) | Full order detail + customer info |
| `PATCH` | `/api/admin/orders/:id/status` | Admin (`orders`) | Update status + `courier`/`awb`/`trackingStages` |

---

## 4. Adoption & Verification Checklist

- [x] `test/admin-customers.e2e-spec.ts` added
- [x] `test/storefront-orders.e2e-spec.ts` extended
- [x] `docs/API_REFERENCE.md` updated
- Run:
  ```bash
  pnpm exec tsc --noEmit
  pnpm run lint
  pnpm docker:test:up
  pnpm test:e2e
  ```

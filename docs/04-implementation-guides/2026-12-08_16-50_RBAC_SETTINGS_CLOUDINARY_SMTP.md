# Admin RBAC, Store Settings, Cloudinary & SMTP

## 1. Microservice Conversion Notes

- **Admin RBAC**: Admin authentication now uses `AdminUser` + `AdminRole` (`permissions: String[]`) instead of `User`. `requireAdmin` loads the active `AdminUser` + `role` on every admin request, and `requirePermission('catalog' | 'orders' | 'marketing' | 'all')` enforces granular access.
- **Media Upload (`IMediaStorageService`)**: Uses `CloudinaryMediaStorageService` when `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` are set (outside `NODE_ENV=test`), falling back to `LocalMediaStorageService` in tests/local without Cloudinary.
- **Email (`IEmailService`)**: Uses `SmtpEmailService` (`nodemailer`) when `SMTP_HOST`, `SMTP_USER`, and `SMTP_PASS` are configured.

---

## 2. Exact Project Code Changes

- **Prisma & Seed**: `prisma/schema.prisma` (`AdminStatus`, `AdminRole`, `AdminUser`, `StoreSettings`), `prisma/seed.ts` (seeds `Super Admin` role + `admin@dzone.local`).
- **Domain**: `src/domain/types/{rbac,settings}.ts`, `src/domain/repositories/{IAdminRbacRepository,IStoreSettingsRepository}.ts`, `src/domain/services/{IAdminRbacService,IStoreSettingsService,IEmailService}.ts`.
- **Infrastructure & Services**: `src/infrastructure/repositories/{adminRbac,storeSettings}.ts`, `src/services/{CloudinaryMediaStorageService,SmtpEmailService}.ts`, `src/middleware/auth.ts`, `src/infrastructure/di.ts`.
- **Routes**:
  - `src/routes/admin/rbac/{dto,service,authController,rolesController,usersController}.ts`
  - `src/routes/admin/settings/{dto,service,adminController,publicController}.ts`
  - Added `requirePermission(...)` hooks on `categories`, `products`, `inventory`, `orders`, and `marketing` admin controllers.

---

## 3. Route Details

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/admin/auth/login` | Public | Admin login (`AdminUser`) |
| `GET` | `/api/admin/auth/me` | Admin | Current admin + role + permissions |
| `GET` | `/api/admin/roles` | Admin | List roles + user counts |
| `POST` / `PATCH /:id` | `/api/admin/roles` | Super Admin (`all`) | Create / update role |
| `GET` / `POST` / `PATCH /:id` / `DELETE /:id` | `/api/admin/users` | Super Admin (`all`) | Manage admin operators |
| `GET` | `/api/settings` | Public | Public storefront config (`?store=`) |
| `GET` | `/api/admin/settings` | Admin | Full store settings (`?store=`) |
| `PUT` | `/api/admin/settings/:store` | Admin | Upsert store settings |

---

## 4. Adoption & Verification Checklist

- [x] `test/admin-rbac-and-settings.e2e-spec.ts` added
- [x] `docs/API_REFERENCE.md` updated
- Run:
  ```bash
  pnpm exec tsc --noEmit
  pnpm run lint
  pnpm docker:test:up
  pnpm test:e2e -- test/admin-rbac-and-settings.e2e-spec.ts
  ```

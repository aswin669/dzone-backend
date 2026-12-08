# Customer Account, Saved Addresses & Password Reset

## 1. Microservice Conversion Notes

- `User` extended with `phone`, `avatar`, `resetToken` (SHA-256 hash), `resetExpires` (30-min TTL), and `addresses Address[]`.
- `POST /api/auth/forgot-password` sends `${FRONTEND_URL}/#/reset-password?token=${rawToken}` via `IEmailService` (`SmtpEmailService`) and returns a generic `200` message regardless of whether the email exists.
- `Address` default management (`createAddress`, `updateAddress`, `deleteAddress`) runs inside `runTransaction(...)` so at most one address per user is `isDefault: true`.

---

## 2. Exact Project Code Changes

- **Prisma**: `prisma/schema.prisma` (`User`, `Address`)
- **Domain**: `src/domain/types/account.ts`, `src/domain/repositories/{IUserRepository,IAddressRepository}.ts`, `src/domain/services/{ICustomerAuthService,IAccountService}.ts`
- **Infrastructure**: `src/infrastructure/repositories/{user,address}.ts`, `src/infrastructure/di.ts`
- **Routes**:
  - `src/routes/storefront/auth/{dto,service,controller}.ts`
  - `src/routes/storefront/account/{dto,service,controller,index}.ts`

---

## 3. Route Details

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/auth/forgot-password` | Public | Request password reset email |
| `POST` | `/api/auth/reset-password` | Public | Reset password with token |
| `GET` | `/api/account/me` | Required JWT | Get customer profile |
| `PATCH` | `/api/account/me` | Required JWT | Update `name`, `phone`, `avatar` |
| `GET` | `/api/account/addresses` | Required JWT | List saved addresses |
| `POST` | `/api/account/addresses` | Required JWT | Add saved address |
| `PATCH` | `/api/account/addresses/:id` | Required JWT | Update saved address |
| `DELETE` | `/api/account/addresses/:id` | Required JWT | Delete saved address |

---

## 4. Adoption & Verification Checklist

- [x] `test/account-and-password-reset.e2e-spec.ts` added
- [x] `docs/API_REFERENCE.md` updated
- Run:
  ```bash
  pnpm exec tsc --noEmit
  pnpm run lint
  pnpm docker:test:up
  pnpm test:e2e -- test/account-and-password-reset.e2e-spec.ts
  ```

# Refresh Token Rotation & Logout (Admin + Customer)

## 1. Microservice Conversion Notes

- **Refresh tokens are opaque, revocable credentials** issued alongside JWT access tokens at login/register. Only the SHA-256 hash is persisted (`refresh_tokens` table); the raw 64-char hex token is returned in the response body and never stored.
- **Rotation**: `POST …/refresh` validates the stored hash (exists, not revoked, not expired, bound to an active subject), revokes it, and issues a fresh access + refresh pair. Replaying an already-rotated token returns `401` (token reuse is rejected).
- **Logout**: `POST …/logout` revokes the presented refresh token. The endpoint is public (works even when the access token has expired) and idempotent — unknown/already-revoked tokens still return `200`.
- **Lifetimes**: refresh token = 30 days (`src/utils/refreshToken.ts`); access tokens unchanged (admin `1d`, customer none).
- **Subject binding**: a `RefreshToken` row links to either `admin_users` or `users` (FK with `onDelete: Cascade`), so deleting an account removes its tokens.

---

## 2. Exact Project Code Changes

- **Prisma**: `prisma/schema.prisma` (`RefreshToken` model + `refreshTokens` relations on `User`/`AdminUser`), `prisma/migrations/20261209120235_add_refresh_tokens/migration.sql`
- **Domain**:
  - `src/domain/repositories/IRefreshTokenRepository.ts` (`create`, `findByHash`, `revoke`)
  - `src/domain/types/rbac.ts` (`AdminLoginResult.refreshToken`, `AdminTokenPair`)
  - `src/domain/services/IAuthService.ts` (`LoginResult.refreshToken`, `TokenPair`)
  - `src/domain/services/IAdminRbacService.ts`, `src/domain/services/ICustomerAuthService.ts` (`refresh`, `logout`)
- **Infrastructure**: `src/infrastructure/repositories/refreshToken.ts`, `src/infrastructure/di.ts` (repo construction + injection into both auth services)
- **Shared util**: `src/utils/refreshToken.ts` (`generateRefreshToken`, `hashRefreshToken`, 30-day expiry)
- **Routes**:
  - `src/routes/admin/rbac/{service,controller,dto}.ts` — `login` now also issues a refresh token; `refresh`/`logout` added
  - `src/routes/storefront/auth/{service,controller,dto}.ts` — `register`/`login` issue refresh tokens; `refresh`/`logout` added
- **Tests**: `test/auth-refresh-logout.e2e-spec.ts`, `test/helpers/test-users.ts` (`AuthSession.refreshToken`), `test/helpers/db.ts` (reset `refreshToken` rows)

---

## 3. Route Details

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/admin/auth/refresh` | Public (body: `refreshToken`) | Rotate admin token pair → `{ accessToken, refreshToken }` |
| `POST` | `/api/admin/auth/logout` | Public (body: `refreshToken`) | Revoke admin refresh token → `{ message }` |
| `POST` | `/api/auth/refresh` | Public (body: `refreshToken`) | Rotate customer token pair → `{ accessToken, refreshToken }` |
| `POST` | `/api/auth/logout` | Public (body: `refreshToken`) | Revoke customer refresh token → `{ message }` |

Existing `POST /api/admin/auth/login`, `POST /api/auth/login`, and `POST /api/auth/register` responses now include `refreshToken` next to `accessToken`.

**Error contract**: `400 BAD_REQUEST` when `refreshToken` is missing/empty; `401 UNAUTHORIZED` (`Invalid or expired refresh token`) for unknown, expired, revoked, reused, or wrong-subject tokens.

---

## 4. Adoption & Verification Checklist

- [x] `test/auth-refresh-logout.e2e-spec.ts` added (rotation, reuse rejection, logout revocation, invalid input — both roles)
- [x] `docs/API_REFERENCE.md` updated (admin + customer auth sections)
- [x] No `app.ts` changes — routes live inside the existing `/api/admin/auth` and `/api/auth` plugins
- [x] Admin logout is auto-audit-logged as `AUTH_POST` by the global `onResponse` hook
- Run:
  ```bash
  pnpm exec tsc --noEmit
  pnpm run lint
  pnpm docker:test:up
  pnpm test:e2e
  ```

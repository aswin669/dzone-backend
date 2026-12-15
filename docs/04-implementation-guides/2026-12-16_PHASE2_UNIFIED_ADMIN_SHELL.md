# Phase 2: Unified admin shell

Part of [the unified admin plan](./2026-12-15_UNIFIED_ADMIN_AND_INFLUENCER_APPLICATIONS_PLAN.md).
Phase 2 puts all three storefronts (D-Zone, Dream Moto and Decore Dreams) behind one admin app with a global storefront switcher. It adds fine-grained permissions and lets an admin account be limited to some storefronts. It also records which storefront each cart line came from.

The frontend half is in `dream-moto-frontend`, on branch `feat/phase2-unified-admin-shell`.

## Permissions

`src/utils/permissions.ts` defines the permission catalog. `GET /api/admin/roles/permissions` returns it.

| Key | Grants |
| --- | --- |
| `catalog.read` / `catalog.write` | Products and categories |
| `inventory.read` / `inventory.adjust` | Stock levels and adjustments |
| `reviews.moderate` | Approving, rejecting and deleting reviews |
| `orders.read` / `orders.update` | Orders and order status |
| `customers.read` / `customers.write` | Customer records |
| `marketing.read` / `marketing.write` | Banners, coupons, flash sales and deals |
| `settings.write` | Storefront settings. Reading settings needs no permission. |
| `admins.manage` | Admin users and roles |
| `audit.read` | Audit log and login history |
| `all` | Everything |

Rules:

- A role may hold only catalog keys, or `all`. The role DTOs reject unknown keys with 400.
- Existing roles keep working. The old module keys map onto the new ones in `LEGACY_MODULE_GRANTS`:

  | Legacy key | Grants |
  | --- | --- |
  | `catalog` | `catalog.*` and `inventory.*` |
  | `orders` | `orders.*` |
  | `customers` | `customers.*` |
  | `marketing` | `marketing.*` |
  | `reviews_moderate` | `reviews.*` |

- `requireAccess({ read, write })` chooses the permission by HTTP method: GET and HEAD need `read`, and anything else needs `write`. A `read` of `null` means that reading needs no permission.
- `GET /api/admin/auth/me` and the login response return `effectivePermissions`. This is the role's keys with legacy keys expanded. The admin app uses it to hide navigation; the API enforces it on every route.

## Storefront-scoped admins

`AdminUser.allowedStores` is a `StoreType[]`.

- An empty list means the admin can work on every storefront. This is true of every existing admin.
- A non-empty list limits the admin to those storefronts.
- Set it with `POST /api/admin/users` or `PATCH /api/admin/users/:id` (`allowedStores`, at most 3, duplicates removed).

`storeScopeGuard` (`src/middleware/auth.ts`) runs on every store-aware admin route. When the admin has no scope, the guard does nothing. For a scoped admin it applies these checks in order:

| Request | Rule |
| --- | --- |
| Body `store`, `stores`, `add`, `remove` | Every storefront named must be in scope, or the API returns 403. |
| `params.store` | Must be in scope. |
| `query.store` | Must be in scope. |
| GET list without `?store=` | Pinned to the admin's single storefront. If the admin has several, the API returns 403 "Select a storefront". |
| Record by `/:id` | A GET needs at least one storefront in common with the record. A write needs all of the record's storefronts to be in scope. A record with no storefronts is allowed. A missing record falls through to the handler's 404. |

The record loaders are in `src/middleware/storeScopeLoaders.ts`: products, categories, orders, coupons (a coupon without a store counts as all three), banners, flash sales and deals.

`PATCH /api/admin/products/:id/storefronts` uses `config: { storeScope: 'body-only' }`. Only `add` and `remove` are checked, so a scoped admin can manage their own storefront on a product that is also listed elsewhere.

## Cart origin

`CartItem.originStore` is a nullable `StoreType`.

- `POST /api/cart/items` accepts `store`, either in the body or as `?store=`.
  - When `store` is given, the product must be purchasable there. Otherwise the API returns 400 `"<name>" is not available on this storefront`.
  - The line records that storefront as its `originStore`.
- The guest-to-customer merge drops lines that are no longer purchasable on their origin storefront.
- Per-store subtotals use the first of these that applies:
  1. The requested `store`.
  2. The line's `originStore`, if the product is still on that storefront.
  3. The product's legacy `store`.
- All three storefronts now send `store` when adding to the cart.

## Schema (migration `20261216090000_phase2_admin_store_scope_cart_origin`)

- `admin_users.allowedStores` is `StoreType[]`, default `{}`.
- `cart_items.originStore` is a nullable `StoreType`.

Both columns are additive. No backfill is needed, and existing admins stay unscoped.

## Frontend (dream-moto-frontend)

- **Header:**
  - The storefront switcher is persisted in `localStorage` (`dzone_admin_brand`) and mirrored to `?store=`.
  - It offers only the admin's allowed storefronts. "All Brands" appears only for unscoped admins.
  - Every list page follows the switcher.
- **Sidebar:**
  - Groups: Catalog, Sales, Marketing, Influencers, Reports and Configuration.
  - Items the admin's `effectivePermissions` do not allow are hidden.
- **Settings:**
  - The role builder uses the permission catalog.
  - Staff rows have storefront chips that set `allowedStores`.
- **Storefront bundles:**
  - The embedded admin console was removed from the Dream Moto and Dream Decore bundles (`public/*/app.js`, about 3,300 lines each) and from their markup.
  - `#/admin` and the ADMIN badges now go to `/admin`.
  - Unknown `/admin/<section>` paths render a 404 page instead of linking into the old embedded console.

## Behaviour changes to note before deploying

- The seeded "Store Manager" role still uses legacy keys. It keeps the same access but has no `settings.write`, so it can no longer save storefront settings. Grant `settings.write` if store managers should keep that ability.
- The roles endpoints moved from `all` to `admins.manage`.
- Analytics, notifications and search are store-scoped but need no permission. Any admin can read them for their storefronts.
- An admin scoped to more than one storefront must pick one before opening a list. "All" is not available to them.

## Tests

`test/admin-store-scope.e2e-spec.ts` (3 tests) covers:

- The permission catalog and legacy-key compatibility.
- The scoped-admin rules: body, query, list pinning and record checks.
- Cart `originStore` and the per-store availability check.

Results:

- Full suite: 16 suites, 64 tests, all passing.
- The migration replays cleanly: `migrate diff` against the replayed database reports no drift.

## Known gaps (later phases)

- The admin product form and bulk storefront controls still offer every storefront to scoped admins. The API rejects the out-of-scope ones with 403; the UI does not hide them yet.
- The admin dashboard home still shows placeholder affiliate data. Real cross-store KPIs are Phase 7.
- The storefront bundles were checked with `node --check`, a cross-check of DOM ids against the markup, and `next build`. They have not been exercised in a browser in this phase.

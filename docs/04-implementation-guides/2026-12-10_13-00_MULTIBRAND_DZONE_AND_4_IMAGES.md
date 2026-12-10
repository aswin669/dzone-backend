# Multi-Brand 3-Storefront Support (`d-zone`, `dream-moto`, `dream-decore`) & 4 Product Images

## 1. Microservice Conversion Notes

- `StoreType` enum extended with `d-zone` (`d_zone @map("d-zone")`).
- `Category` and `Product` now support `stores: StoreType[]` (backfilled from legacy `store` in migration `20261210130000_multibrand_dzone`) while still returning `store: stores[0]` for backwards compatibility.
- Centralized inventory: one `Product` / `ProductVariant` record is shared across all assigned storefronts; `POST /api/orders` accepts `originStore` (`d-zone` → `DZ-`, `dream-moto` → `DM-`, `dream-decore` → `DD-`).
- `Product` now includes `weight`, `dimensions`, `seoTitle`, `seoDescription`, `isNewArrival`, and enforces max 4 product images (`image` primary + up to 3 `gallery` images).

---

## 2. Exact Project Code Changes

- **Prisma**: `prisma/schema.prisma`, `prisma/migrations/20261210130000_multibrand_dzone/migration.sql`
- **Utils & Domain**: `src/utils/{store,validation}.ts`, `src/domain/types/{catalog,cart,visitor}.ts`, `src/domain/repositories/{ICategoryRepository,IProductRepository}.ts`, `src/domain/services/{IAdminCategoryService,IAdminProductService,IStorefrontProductService,IOrderService}.ts`
- **Infrastructure & Routes**: `src/infrastructure/repositories/{category,product,cart,marketing,analytics}.ts`, `src/routes/admin/{categories,products}/*`, `src/routes/storefront/{categories,products,orders}/*`

---

## 3. Route Details

- `POST /api/admin/categories`, `PATCH /api/admin/categories/:id`: accept `stores: ['d-zone', 'dream-moto', 'dream-decore']`, `bannerImage`, `isVisible`.
- `POST /api/admin/products`, `PATCH /api/admin/products/:id`: accept `stores`, `gallery` (max 3), `weight`, `dimensions`, `seoTitle`, `seoDescription`, `isNewArrival`; validates `categoryId` overlaps with `stores`.
- `GET /api/products`, `GET /api/admin/products`: support `?store=d-zone|dream-moto|dream-decore` and `?isNewArrival=true`.
- `POST /api/orders`: accepts `originStore` (`d-zone` / `dream-moto` / `dream-decore`).
- `GET /api/admin/analytics/dashboard`: includes `revenueByStorefront` breakdown.

---

## 4. Adoption & Verification Checklist

- [x] `pnpm exec prisma migrate deploy` applied to Neon
- [x] `pnpm exec tsc --noEmit` & `pnpm run lint` passed

# Phase 1: Multi-storefront catalog

Part of [the unified admin plan](./2026-12-15_UNIFIED_ADMIN_AND_INFLUENCER_APPLICATIONS_PLAN.md).
Phase 1 makes one product record appear on any combination of D-Zone, Dream Moto and Decore Dreams. It also turns subcategories into real rows that carry the parent category's storefronts.

## Rules

| Rule | Where it is enforced |
| --- | --- |
| A published (`Active`) product is on at least one storefront. A Draft may have none. | `AdminProductService.assertPublishable`, plus the database `CHECK products_published_requires_storefront` |
| Every storefront on a product is also on its category. | `assertCategoryCoversStores` (400 with `missingStores`, `categoryStores`) |
| A product's `categoryId` is a top-level category. Its `subcategoryId` is a child of that category. | `loadTopLevelCategory`, `resolveSubcategory` (400) |
| Removing a storefront from a product never deletes it. That storefront's limited deals are turned off and the product leaves that storefront's flash sales. | `ProductRepository.detachFromStorefronts` |
| A published product cannot lose its last storefront. | `planStorefrontChange` (400: "Move it to Draft first") |
| Removing a storefront from a category that has products needs `confirmStoreRemoval: true`. Without it the API returns 409 with `impacts`. | `AdminCategoryService.update` |
| Subcategories inherit the parent's storefronts and cannot set their own. | `updateSubcategory` (400), `setChildrenStores` |
| A subcategory or category still used by products cannot be deleted or dropped. | 409 |
| A limited deal's product must be listed on the deal's storefront. Before this phase, only the legacy single `store` was checked. | `MarketingService.assertProductOnStore` |

## Schema (migration `20261215140000_phase1_subcategories_publish_rule`)

- `categories`: new columns `parentId` (self foreign key, `RESTRICT`), `seoTitle` and `seoDescription`.
- `products`: new column `subcategoryId` (foreign key to `categories`, `RESTRICT`).
- The legacy `categories.subcategories text[]` and `products.subcategory` text columns stay. They are kept in sync from the child rows, so older clients and the storefront apps keep working.

The migration backfills existing data. It was tested on a copy of the database seeded with legacy-shaped rows:

1. It creates child rows from `subcategories[]` and from any product subcategory text not in that list.
   - Names are trimmed and de-duplicated without regard to case.
   - Blank names are dropped.
   - The slug is `<parent-slug>-<name>`. If that slug is already taken, an md5 suffix is added.
2. It links products to the child rows by name, case-insensitive.
3. It sets `products.stores = ARRAY[store]` wherever `stores` was empty.
4. It moves `Active` products that still have no storefront to `Draft`. This is the only change existing shoppers could see. Before you deploy, run:
   ```sql
   SELECT id, name FROM products WHERE status = 'Active' AND cardinality(stores) = 0 AND store IS NULL;
   ```
5. It adds the `CHECK` constraint.

## API

| Method and path | Purpose |
| --- | --- |
| `POST /api/admin/categories/:id/subcategories` | Create a subcategory. Body: `{name, slug?, image?, description?, status?, isVisible?, sortOrder?}` |
| `GET /api/admin/categories/:id/impact?store=` | Before removing a storefront from a category, see `{productsAffected, publishedProductsAffected, publishedOnlyOnThisStore, sample[]}` |
| `PATCH /api/admin/categories/:id` | Same as before, plus `seoTitle`, `seoDescription` and `confirmStoreRemoval` |
| `PATCH /api/admin/products/:id/storefronts` | `{add?: StoreSlug[], remove?: StoreSlug[]}` |
| `POST /api/admin/products/bulk/storefronts` | `{productIds (1–200), add?, remove?}`. All-or-nothing: returns 400 with `errors[]` if any product fails |
| `GET /api/admin/products` | New filters `subcategoryId` and `stock=in|low|out` |

Behaviour changes in existing endpoints:

- `GET /api/admin/categories` returns top-level categories only, with `children[]` nested. `subcategories` (names) is still present.
- Product and category payloads now include `subcategoryId`, `parentId` and `children`, and `store` can be `null`.
- `POST /api/admin/products` accepts `stores: []` when `status` is `Draft`.
- `GET /api/products?category=<slug>` also accepts a subcategory slug. A parent slug matches products in any of its subcategories.

## Tests

`test/catalog-multistore.e2e-spec.ts` has 8 tests covering the rules above. The full suite passes: 15 suites, 61 tests.

## Known gaps (later phases)

- Flash sales still do not check that their products are listed on the sale's storefront.
- The storefront apps (`public/moto/app.js`, `public/decore/app.js`) still read `subcategory` names. They work through the synced legacy fields.

-- Remove subcategories completely: categories become a single flat level.
-- Products keep their main category; anything filed directly under a
-- subcategory row is moved up to that row's parent before the rows go.

-- 1. Products and per-store placements that point at a subcategory row as
--    their category move to the parent category.
UPDATE "products" p
SET "categoryId" = c."parentId"
FROM "categories" c
WHERE p."categoryId" = c."id" AND c."parentId" IS NOT NULL;

UPDATE "product_placements" pl
SET "categoryId" = c."parentId"
FROM "categories" c
WHERE pl."categoryId" = c."id" AND c."parentId" IS NOT NULL;

-- 2. Drop the subcategory links on products and placements.
ALTER TABLE "products" DROP CONSTRAINT "products_subcategoryId_fkey";
ALTER TABLE "product_placements" DROP CONSTRAINT "product_placements_subcategoryId_fkey";

DROP INDEX "products_subcategoryId_idx";
DROP INDEX "product_placements_store_subcategoryId_idx";
DROP INDEX "product_placements_subcategoryId_idx";

ALTER TABLE "products" DROP COLUMN "subcategory",
DROP COLUMN "subcategoryId";

ALTER TABLE "product_placements" DROP COLUMN "subcategoryId";

-- 3. Delete the subcategory rows themselves (nothing references them now).
DELETE FROM "categories" WHERE "parentId" IS NOT NULL;

-- 4. Drop the tree columns on categories.
ALTER TABLE "categories" DROP CONSTRAINT "categories_parentId_fkey";

DROP INDEX "categories_parentId_idx";

ALTER TABLE "categories" DROP COLUMN "parentId",
DROP COLUMN "subcategories";

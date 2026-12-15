-- AlterTable
ALTER TABLE "categories" ADD COLUMN     "parentId" TEXT,
ADD COLUMN     "seoDescription" TEXT,
ADD COLUMN     "seoTitle" TEXT;

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "subcategoryId" TEXT;

-- CreateIndex
CREATE INDEX "categories_parentId_idx" ON "categories"("parentId");

-- CreateIndex
CREATE INDEX "products_subcategoryId_idx" ON "products"("subcategoryId");

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_subcategoryId_fkey" FOREIGN KEY ("subcategoryId") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Backfill 1: subcategories become child category rows.
-- Sources: each top-level category's legacy subcategories[] names, plus any
-- free-text Product.subcategory values not in that list (so nothing is lost).
-- Children inherit the parent's storefronts. Names are de-duplicated
-- case-insensitively; slugs are "<parent-slug>-<name>", suffixed if taken.
-- ---------------------------------------------------------------------------
WITH source_names AS (
  SELECT p."id" AS parent_id, btrim(s.name) AS name, s.ord::int AS ord
  FROM "categories" p
  CROSS JOIN LATERAL unnest(p."subcategories") WITH ORDINALITY AS s(name, ord)
  WHERE p."parentId" IS NULL AND btrim(s.name) <> ''
  UNION ALL
  SELECT pr."categoryId", btrim(pr."subcategory"), 100000
  FROM "products" pr
  WHERE pr."subcategory" IS NOT NULL AND btrim(pr."subcategory") <> ''
),
deduped AS (
  SELECT DISTINCT ON (parent_id, lower(name)) parent_id, name, ord
  FROM source_names
  ORDER BY parent_id, lower(name), ord
),
ranked AS (
  SELECT d.parent_id, d.name,
         (ROW_NUMBER() OVER (PARTITION BY d.parent_id ORDER BY d.ord, d.name) - 1)::int AS sort_order,
         p."slug" || '-' || COALESCE(
           NULLIF(btrim(regexp_replace(lower(d.name), '[^a-z0-9]+', '-', 'g'), '-'), ''),
           'sub'
         ) AS candidate_slug,
         p."stores", p."store"
  FROM deduped d
  JOIN "categories" p ON p."id" = d.parent_id
)
INSERT INTO "categories"
  ("id", "store", "stores", "name", "slug", "subcategories", "status", "isVisible",
   "sortOrder", "parentId", "createdAt", "updatedAt")
SELECT
  'sub' || substr(md5(r.parent_id || '/' || lower(r.name)), 1, 22),
  r."store", r."stores", r.name,
  CASE
    WHEN EXISTS (SELECT 1 FROM "categories" c WHERE c."slug" = r.candidate_slug)
      OR (SELECT count(*) FROM ranked r2 WHERE r2.candidate_slug = r.candidate_slug) > 1
    THEN r.candidate_slug || '-' || substr(md5(r.parent_id || '/' || lower(r.name)), 1, 6)
    ELSE r.candidate_slug
  END,
  ARRAY[]::TEXT[], 'Active', true, r.sort_order, r.parent_id, NOW(), NOW()
FROM ranked r;

-- Keep the legacy names array in sync with the children (old clients read it).
UPDATE "categories" p
SET "subcategories" = COALESCE(
  (SELECT array_agg(c."name" ORDER BY c."sortOrder", c."name")
   FROM "categories" c WHERE c."parentId" = p."id"),
  ARRAY[]::TEXT[])
WHERE p."parentId" IS NULL;

-- ---------------------------------------------------------------------------
-- Backfill 2: link products to their subcategory row (by name, case-insensitive).
-- ---------------------------------------------------------------------------
UPDATE "products" pr
SET "subcategoryId" = c."id", "subcategory" = c."name"
FROM "categories" c
WHERE c."parentId" = pr."categoryId"
  AND lower(c."name") = lower(btrim(pr."subcategory"))
  AND pr."subcategoryId" IS NULL;

-- ---------------------------------------------------------------------------
-- Backfill 3 + rule: a published product must be on at least one storefront.
-- ---------------------------------------------------------------------------
UPDATE "products"
SET "stores" = ARRAY["store"]
WHERE cardinality("stores") = 0 AND "store" IS NOT NULL;

-- Published products assigned to no storefront were invisible everywhere;
-- move them to Draft so the rule below can hold. No row is deleted.
UPDATE "products"
SET "status" = 'Draft'
WHERE "status" = 'Active' AND cardinality("stores") = 0;

ALTER TABLE "products"
  ADD CONSTRAINT "products_published_requires_storefront"
  CHECK ("status" <> 'Active' OR cardinality("stores") >= 1);

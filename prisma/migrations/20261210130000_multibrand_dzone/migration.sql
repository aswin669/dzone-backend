-- AlterEnum
ALTER TYPE "StoreType" ADD VALUE IF NOT EXISTS 'd-zone';

-- DropIndex
DROP INDEX IF EXISTS "categories_store_slug_key";
DROP INDEX IF EXISTS "categories_store_status_idx";
DROP INDEX IF EXISTS "products_store_slug_key";
DROP INDEX IF EXISTS "products_store_status_idx";

-- AlterTable categories
ALTER TABLE "categories"
  ALTER COLUMN "store" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "stores" "StoreType"[] NOT NULL DEFAULT ARRAY[]::"StoreType"[],
  ADD COLUMN IF NOT EXISTS "bannerImage" TEXT,
  ADD COLUMN IF NOT EXISTS "isVisible" BOOLEAN NOT NULL DEFAULT true;

-- Backfill categories.stores from existing store
UPDATE "categories"
SET "stores" = ARRAY["store"]
WHERE "store" IS NOT NULL AND cardinality("stores") = 0;

-- AlterTable products
ALTER TABLE "products"
  ALTER COLUMN "store" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "stores" "StoreType"[] NOT NULL DEFAULT ARRAY[]::"StoreType"[],
  ADD COLUMN IF NOT EXISTS "isNewArrival" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "weight" TEXT,
  ADD COLUMN IF NOT EXISTS "dimensions" JSONB,
  ADD COLUMN IF NOT EXISTS "seoTitle" TEXT,
  ADD COLUMN IF NOT EXISTS "seoDescription" TEXT;

-- Backfill products.stores from existing store
UPDATE "products"
SET "stores" = ARRAY["store"]
WHERE "store" IS NOT NULL AND cardinality("stores") = 0;

-- CreateIndex
CREATE UNIQUE INDEX "categories_slug_key" ON "categories"("slug");
CREATE INDEX "categories_stores_idx" ON "categories" USING GIN ("stores");
CREATE INDEX "categories_status_idx" ON "categories"("status");

CREATE UNIQUE INDEX "products_slug_key" ON "products"("slug");
CREATE INDEX "products_stores_idx" ON "products" USING GIN ("stores");
CREATE INDEX "products_status_idx" ON "products"("status");

-- CreateTable
CREATE TABLE "product_placements" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "store" "StoreType" NOT NULL,
    "categoryId" TEXT NOT NULL,
    "subcategoryId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "product_placements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "product_placements_store_categoryId_idx" ON "product_placements"("store", "categoryId");

-- CreateIndex
CREATE INDEX "product_placements_store_subcategoryId_idx" ON "product_placements"("store", "subcategoryId");

-- CreateIndex
CREATE INDEX "product_placements_categoryId_idx" ON "product_placements"("categoryId");

-- CreateIndex
CREATE INDEX "product_placements_subcategoryId_idx" ON "product_placements"("subcategoryId");

-- CreateIndex
CREATE UNIQUE INDEX "product_placements_productId_store_key" ON "product_placements"("productId", "store");

-- AddForeignKey
ALTER TABLE "product_placements" ADD CONSTRAINT "product_placements_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_placements" ADD CONSTRAINT "product_placements_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_placements" ADD CONSTRAINT "product_placements_subcategoryId_fkey" FOREIGN KEY ("subcategoryId") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Every existing product gets a placement per storefront it is on, using its
-- current category and subcategory, so nothing moves on any storefront.
INSERT INTO "product_placements" ("id", "productId", "store", "categoryId", "subcategoryId", "createdAt", "updatedAt")
SELECT 'pl' || substr(md5(p."id" || ':' || s::text), 1, 23), p."id", s, p."categoryId", p."subcategoryId", NOW(), NOW()
FROM "products" p
CROSS JOIN LATERAL unnest(p."stores") AS s
ON CONFLICT ("productId", "store") DO NOTHING;

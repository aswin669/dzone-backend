-- Each storefront gets its own wishlist.

ALTER TABLE "wishlist_items" ADD COLUMN "store" "StoreType";

DROP INDEX "wishlist_items_userId_productId_key";

-- Saved items were visible on every storefront selling the product, so keep
-- them there: the existing row takes the first storefront...
UPDATE "wishlist_items" w
SET "store" = COALESCE(p."stores"[1], p."store", 'd-zone'::"StoreType")
FROM "products" p
WHERE p."id" = w."productId";

-- ...and each further storefront gets a copy.
INSERT INTO "wishlist_items" ("id", "userId", "productId", "store", "createdAt")
SELECT gen_random_uuid()::text, w."userId", w."productId", s."store", w."createdAt"
FROM "wishlist_items" w
JOIN "products" p ON p."id" = w."productId"
CROSS JOIN LATERAL (SELECT DISTINCT unnest(p."stores") AS "store") s
WHERE s."store" <> w."store";

ALTER TABLE "wishlist_items" ALTER COLUMN "store" SET NOT NULL;

CREATE UNIQUE INDEX "wishlist_items_userId_productId_store_key" ON "wishlist_items"("userId", "productId", "store");

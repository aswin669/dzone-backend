-- Email verification for customers.
ALTER TABLE "users" ADD COLUMN "emailVerifiedAt" TIMESTAMP(3);
ALTER TABLE "users" ADD COLUMN "verifyToken" TEXT;
ALTER TABLE "users" ADD COLUMN "verifyExpires" TIMESTAMP(3);

-- How often one customer may use a coupon; null is unlimited.
ALTER TABLE "coupons" ADD COLUMN "perCustomerLimit" INTEGER DEFAULT 1;

-- Return requests from customers.
CREATE TYPE "ReturnStatus" AS ENUM ('REQUESTED', 'APPROVED', 'REJECTED', 'COMPLETED');

CREATE TABLE "return_requests" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "userId" TEXT,
    "reason" TEXT NOT NULL,
    "details" TEXT,
    "status" "ReturnStatus" NOT NULL DEFAULT 'REQUESTED',
    "adminNote" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "return_requests_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "return_requests_orderId_createdAt_idx" ON "return_requests"("orderId", "createdAt");
CREATE INDEX "return_requests_status_createdAt_idx" ON "return_requests"("status", "createdAt");
ALTER TABLE "return_requests" ADD CONSTRAINT "return_requests_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "return_requests" ADD CONSTRAINT "return_requests_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Newsletter signups.
CREATE TABLE "newsletter_subscribers" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "store" "StoreType" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "newsletter_subscribers_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "newsletter_subscribers_email_store_key" ON "newsletter_subscribers"("email", "store");

-- Ratings come from approved reviews only. Products carrying a rating that no
-- review supports go back to unrated.
UPDATE "products" p
SET "rating" = COALESCE(r."avg", 0), "ratingCount" = COALESCE(r."n", 0)
FROM "products" q
LEFT JOIN (
  SELECT "productId", ROUND(AVG("rating")::numeric, 1)::float8 AS "avg", COUNT(*)::int AS "n"
  FROM "reviews" WHERE "status" = 'APPROVED' GROUP BY "productId"
) r ON r."productId" = q."id"
WHERE p."id" = q."id"
  AND (p."rating" <> COALESCE(r."avg", 0) OR p."ratingCount" <> COALESCE(r."n", 0));

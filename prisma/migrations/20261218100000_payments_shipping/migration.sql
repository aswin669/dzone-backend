-- CreateEnum
CREATE TYPE "ShipmentStatus" AS ENUM ('CREATED', 'AWB_ASSIGNED', 'PICKUP_SCHEDULED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'UNDELIVERED', 'RTO_INITIATED', 'RTO_DELIVERED', 'CANCELLED', 'LOST');

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "trackingUrl" TEXT;

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "packageHeightCm" DECIMAL(8,1),
ADD COLUMN     "packageLengthCm" DECIMAL(8,1),
ADD COLUMN     "packageWidthCm" DECIMAL(8,1),
ADD COLUMN     "shippingWeightGrams" INTEGER;

-- AlterTable
ALTER TABLE "refunds" ADD COLUMN     "gatewayStatus" TEXT,
ADD COLUMN     "gatewayStatusAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "store_settings" ADD COLUMN     "shippingConfig" JSONB;

-- CreateTable
CREATE TABLE "shipments" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'SHIPROCKET',
    "providerOrderId" TEXT,
    "providerShipmentId" TEXT,
    "awb" TEXT,
    "courierId" INTEGER,
    "courierName" TEXT,
    "status" "ShipmentStatus" NOT NULL DEFAULT 'CREATED',
    "rawStatus" TEXT,
    "paymentMode" "PaymentMethod" NOT NULL,
    "codAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "weightGrams" INTEGER NOT NULL,
    "lengthCm" DECIMAL(8,1) NOT NULL,
    "widthCm" DECIMAL(8,1) NOT NULL,
    "heightCm" DECIMAL(8,1) NOT NULL,
    "freightCharge" DECIMAL(12,2),
    "labelUrl" TEXT,
    "manifestUrl" TEXT,
    "invoiceUrl" TEXT,
    "estimatedDelivery" TIMESTAMP(3),
    "pickupScheduledAt" TIMESTAMP(3),
    "pickedUpAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "lastEventAt" TIMESTAMP(3),
    "lastPolledAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shipments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shipment_events" (
    "id" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "status" "ShipmentStatus" NOT NULL,
    "rawStatus" TEXT NOT NULL,
    "location" TEXT,
    "description" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "source" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shipment_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "shipments_providerShipmentId_key" ON "shipments"("providerShipmentId");

-- CreateIndex
CREATE UNIQUE INDEX "shipments_awb_key" ON "shipments"("awb");

-- CreateIndex
CREATE INDEX "shipments_orderId_idx" ON "shipments"("orderId");

-- CreateIndex
CREATE INDEX "shipments_status_lastEventAt_idx" ON "shipments"("status", "lastEventAt");

-- CreateIndex
CREATE INDEX "shipment_events_shipmentId_occurredAt_idx" ON "shipment_events"("shipmentId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "shipment_events_shipmentId_rawStatus_occurredAt_key" ON "shipment_events"("shipmentId", "rawStatus", "occurredAt");

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipment_events" ADD CONSTRAINT "shipment_events_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "shipments"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- One live shipment per order; a cancelled one can be replaced.
CREATE UNIQUE INDEX IF NOT EXISTS "shipments_active_order_key"
  ON "shipments" ("orderId")
  WHERE "status" <> 'CANCELLED';

ALTER TABLE "shipments" ADD CONSTRAINT "shipments_weight_positive" CHECK ("weightGrams" > 0);

-- Backfill shipping weight from the free-text weight ("1.2 kg", "500 g", "2 lb").
-- Values outside 1 g .. 100 kg (the admin form's limits) are left empty.
UPDATE "products" p
SET "shippingWeightGrams" = w.grams
FROM (
  SELECT "id", ROUND(CAST(substring(replace(lower("weight"), ',', '') from '[0-9]{1,6}(?:\.[0-9]{1,3})?') AS NUMERIC) *
    CASE
      WHEN lower("weight") ~ '(kg|kilo)' THEN 1000
      WHEN lower("weight") ~ '(lb|pound)' THEN 453.6
      WHEN lower("weight") ~ '(g|gm|gram)' THEN 1
    END) AS grams
  FROM "products"
  WHERE "weight" ~ '[0-9]'
    AND lower("weight") ~ '(kg|kilo|lb|pound|g|gm|gram)'
    AND "shippingWeightGrams" IS NULL
) w
WHERE w."id" = p."id" AND w.grams BETWEEN 1 AND 100000;

-- Backfill package size from dimensions JSON { length, width, height, unit }.
-- Only numeric values that come to 0.1 .. 500 cm are used.
UPDATE "products" p
SET "packageLengthCm" = d.l, "packageWidthCm" = d.w, "packageHeightCm" = d.h
FROM (
  SELECT "id",
    ROUND(CASE WHEN jsonb_typeof("dimensions"->'length') = 'number' THEN CAST("dimensions"->>'length' AS NUMERIC) END * k, 1) AS l,
    ROUND(CASE WHEN jsonb_typeof("dimensions"->'width')  = 'number' THEN CAST("dimensions"->>'width'  AS NUMERIC) END * k, 1) AS w,
    ROUND(CASE WHEN jsonb_typeof("dimensions"->'height') = 'number' THEN CAST("dimensions"->>'height' AS NUMERIC) END * k, 1) AS h
  FROM (
    SELECT "id", "dimensions",
      CASE lower(coalesce("dimensions"->>'unit', 'cm'))
        WHEN 'cm' THEN 1.0 WHEN 'mm' THEN 0.1 WHEN 'm' THEN 100.0
        WHEN 'in' THEN 2.54 WHEN 'inch' THEN 2.54 WHEN 'inches' THEN 2.54
      END AS k
    FROM "products"
    WHERE jsonb_typeof("dimensions") = 'object'
  ) u
) d
WHERE d."id" = p."id"
  AND d.l BETWEEN 0.1 AND 500 AND d.w BETWEEN 0.1 AND 500 AND d.h BETWEEN 0.1 AND 500;

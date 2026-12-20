-- ONLINE orders are now confirmed only when their payment completes. Orders
-- placed before this change were confirmed while still unpaid: move them back
-- to PENDING ("awaiting payment") and record why in their history.
INSERT INTO "order_status_events" ("id", "orderId", "fromStatus", "toStatus", "actor", "note", "createdAt")
SELECT 'mig_await_' || "id", "id", 'CONFIRMED', 'PENDING', 'SYSTEM', 'Awaiting online payment', NOW()
FROM "orders"
WHERE "paymentMethod" = 'ONLINE' AND "paymentStatus" = 'PENDING' AND "orderStatus" = 'CONFIRMED';

UPDATE "orders"
SET "orderStatus" = 'PENDING', "updatedAt" = NOW()
WHERE "paymentMethod" = 'ONLINE' AND "paymentStatus" = 'PENDING' AND "orderStatus" = 'CONFIRMED';

-- AlterTable
ALTER TABLE "admin_users" ADD COLUMN     "allowedStores" "StoreType"[] DEFAULT ARRAY[]::"StoreType"[];

-- AlterTable
ALTER TABLE "cart_items" ADD COLUMN     "originStore" "StoreType";


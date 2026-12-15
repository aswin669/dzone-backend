import type { PrismaTransactionClient } from '../../utils/transaction';
import type { PaginatedResult, StoreSlug } from '../types/catalog';
import type {
  InventoryMovementEntity,
  InventoryReason,
} from '../types/inventory';

export interface RecordMovementData {
  productId: string;
  variantId: string | null;
  delta: number;
  balanceAfter: number;
  reason: InventoryReason;
  store: StoreSlug | null;
  orderId: string | null;
  adminUserId: string | null;
  note: string | null;
}

export interface InventoryMovementFilter {
  productId?: string;
  orderId?: string;
  reason?: InventoryReason;
  page: number;
  limit: number;
}

/**
 * Low-level stock primitives. All writes are atomic single statements; the
 * conditional decrements return null instead of letting stock go negative.
 */
export interface IInventoryRepository {
  /** Returns the new stock, or null if fewer than `qty` units were available. */
  decrementProduct(
    productId: string,
    qty: number,
    tx: PrismaTransactionClient,
  ): Promise<number | null>;
  decrementVariant(
    variantId: string,
    qty: number,
    tx: PrismaTransactionClient,
  ): Promise<number | null>;
  incrementProduct(
    productId: string,
    qty: number,
    tx: PrismaTransactionClient,
  ): Promise<number>;
  incrementVariant(
    variantId: string,
    qty: number,
    tx: PrismaTransactionClient,
  ): Promise<number>;
  /** Locks the row, sets stock, returns the previous and new values. */
  setProductStock(
    productId: string,
    stock: number,
    tx: PrismaTransactionClient,
  ): Promise<{ before: number; after: number } | null>;
  setVariantStock(
    variantId: string,
    stock: number,
    tx: PrismaTransactionClient,
  ): Promise<{ before: number; after: number } | null>;
  /**
   * For products with variants, Product.stock is derived: Σ variant.stock.
   * Recomputes and stores it; returns the new total.
   */
  syncProductStockFromVariants(
    productId: string,
    tx: PrismaTransactionClient,
  ): Promise<number>;
  recordMovement(
    data: RecordMovementData,
    tx: PrismaTransactionClient,
  ): Promise<void>;
  findMovements(
    filter: InventoryMovementFilter,
  ): Promise<PaginatedResult<InventoryMovementEntity>>;
}

import type { PrismaTransactionClient } from '../../utils/transaction';
import type { InventoryMovementFilter } from '../repositories/IInventoryRepository';
import type { PaginatedResult, StoreSlug } from '../types/catalog';
import type {
  InventoryMovementEntity,
  MovementContext,
  StockAdjustmentResult,
  StockLine,
  StockListFilter,
  StockMismatch,
  StockRow,
} from '../types/inventory';

/**
 * The only component allowed to change stock. One stock figure per product
 * (or per variant) is shared by every storefront the product is listed on.
 *
 * Invariant: when a product has variants, Product.stock === Σ variant.stock.
 */
export interface IInventoryService {
  /** Removes stock. Throws BadRequestError when not enough is available. */
  deduct(
    line: StockLine & { productName: string },
    ctx: MovementContext,
    tx: PrismaTransactionClient,
  ): Promise<void>;
  /** Returns stock (cancellations, restocking refunds). */
  restock(
    line: StockLine,
    ctx: MovementContext,
    tx: PrismaTransactionClient,
  ): Promise<void>;
  /** Sets an absolute stock level (admin adjustment) and records the delta. */
  setStock(
    target: { productId: string; variantId: string | null; stock: number },
    ctx: MovementContext,
    tx: PrismaTransactionClient,
  ): Promise<void>;
  /** Records a stock change already written by another path (e.g. product create/edit). */
  recordExternalChange(
    target: {
      productId: string;
      variantId: string | null;
      before: number;
      after: number;
    },
    ctx: MovementContext,
    tx: PrismaTransactionClient,
  ): Promise<void>;
  listMovements(
    filter: InventoryMovementFilter,
  ): Promise<PaginatedResult<InventoryMovementEntity>>;
  listStock(filter: StockListFilter): Promise<PaginatedResult<StockRow>>;
  /** Adds (delta > 0) or removes (delta < 0) units with an ADMIN_ADJUST ledger row. */
  adjust(
    input: { productId: string; variantId: string | null; delta: number; note: string },
    actor: { adminUserId: string | null },
  ): Promise<StockAdjustmentResult>;
  findStockMismatches(store?: StoreSlug): Promise<StockMismatch[]>;
  reconcileProduct(
    productId: string,
    actor: { adminUserId: string | null },
  ): Promise<{ productId: string; before: number; after: number }>;
}

import type { PrismaTransactionClient } from '../../utils/transaction';
import type { InventoryMovementFilter } from '../repositories/IInventoryRepository';
import type { PaginatedResult } from '../types/catalog';
import type {
  InventoryMovementEntity,
  MovementContext,
  StockLine,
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
}

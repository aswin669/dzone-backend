import type {
  IInventoryRepository,
  InventoryMovementFilter,
} from '../../../domain/repositories/IInventoryRepository';
import type { IInventoryService } from '../../../domain/services/IInventoryService';
import type { PaginatedResult, StoreSlug } from '../../../domain/types/catalog';
import type {
  InventoryMovementEntity,
  MovementContext,
  StockAdjustmentResult,
  StockLine,
  StockListFilter,
  StockMismatch,
  StockRow,
} from '../../../domain/types/inventory';
import { BadRequestError, NotFoundError } from '../../../utils/errors';
import {
  type PrismaTransactionClient,
  runTransaction,
} from '../../../utils/transaction';

export class InventoryService implements IInventoryService {
  constructor(private readonly inventoryRepo: IInventoryRepository) {}

  async deduct(
    line: StockLine & { productName: string },
    ctx: MovementContext,
    tx: PrismaTransactionClient,
  ): Promise<void> {
    if (line.qty <= 0) return;

    if (line.variantId) {
      const variantStock = await this.inventoryRepo.decrementVariant(
        line.variantId,
        line.qty,
        tx,
      );
      if (variantStock === null) {
        throw new BadRequestError(`Insufficient stock for ${line.productName}`);
      }
      // Product.stock is derived from its variants; recompute, never decrement
      // separately (that is how the two figures drifted apart before).
      await this.inventoryRepo.syncProductStockFromVariants(line.productId, tx);
      await this.record(line, -line.qty, variantStock, ctx, tx);
      return;
    }

    const productStock = await this.inventoryRepo.decrementProduct(
      line.productId,
      line.qty,
      tx,
    );
    if (productStock === null) {
      throw new BadRequestError(`Insufficient stock for ${line.productName}`);
    }
    await this.record(line, -line.qty, productStock, ctx, tx);
  }

  async restock(
    line: StockLine,
    ctx: MovementContext,
    tx: PrismaTransactionClient,
  ): Promise<void> {
    if (line.qty <= 0) return;

    if (line.variantId) {
      const variantStock = await this.inventoryRepo.incrementVariant(
        line.variantId,
        line.qty,
        tx,
      );
      await this.inventoryRepo.syncProductStockFromVariants(line.productId, tx);
      await this.record(line, line.qty, variantStock, ctx, tx);
      return;
    }

    const productStock = await this.inventoryRepo.incrementProduct(
      line.productId,
      line.qty,
      tx,
    );
    await this.record(line, line.qty, productStock, ctx, tx);
  }

  async setStock(
    target: { productId: string; variantId: string | null; stock: number },
    ctx: MovementContext,
    tx: PrismaTransactionClient,
  ): Promise<void> {
    if (target.stock < 0) {
      throw new BadRequestError('Stock cannot be negative');
    }

    if (target.variantId) {
      const result = await this.inventoryRepo.setVariantStock(
        target.variantId,
        target.stock,
        tx,
      );
      if (!result) throw new NotFoundError('Variant not found');
      await this.inventoryRepo.syncProductStockFromVariants(target.productId, tx);
      await this.recordExternalChange(
        { ...target, before: result.before, after: result.after },
        ctx,
        tx,
      );
      return;
    }

    const result = await this.inventoryRepo.setProductStock(
      target.productId,
      target.stock,
      tx,
    );
    if (!result) throw new NotFoundError('Product not found');
    await this.recordExternalChange(
      { ...target, before: result.before, after: result.after },
      ctx,
      tx,
    );
  }

  async recordExternalChange(
    target: {
      productId: string;
      variantId: string | null;
      before: number;
      after: number;
    },
    ctx: MovementContext,
    tx: PrismaTransactionClient,
  ): Promise<void> {
    const delta = target.after - target.before;
    if (delta === 0) return;
    await this.record(
      { productId: target.productId, variantId: target.variantId, qty: 0 },
      delta,
      target.after,
      ctx,
      tx,
    );
  }

  async listMovements(
    filter: InventoryMovementFilter,
  ): Promise<PaginatedResult<InventoryMovementEntity>> {
    return this.inventoryRepo.findMovements(filter);
  }

  async listStock(filter: StockListFilter): Promise<PaginatedResult<StockRow>> {
    return this.inventoryRepo.listStock(filter);
  }

  /**
   * Adds or removes units (a delivery arrived, a count found breakage). A
   * removal never takes stock below zero. Products with variants are
   * adjusted per variant; their total follows.
   */
  async adjust(
    input: { productId: string; variantId: string | null; delta: number; note: string },
    actor: { adminUserId: string | null },
  ): Promise<StockAdjustmentResult> {
    if (!Number.isInteger(input.delta) || input.delta === 0) {
      throw new BadRequestError('Adjustment must be a non-zero whole number');
    }

    return runTransaction(async (tx) => {
      const target = await this.inventoryRepo.describeTarget(
        input.productId,
        input.variantId,
        tx,
      );
      if (!target) throw new NotFoundError('Product not found');
      if (target.variantCount > 0 && !input.variantId) {
        throw new BadRequestError(
          'This product has variants; adjust a specific variant',
        );
      }
      if (input.variantId && !target.variantOnProduct) {
        throw new NotFoundError('Variant not found on this product');
      }

      const line = {
        productId: input.productId,
        variantId: input.variantId,
        qty: Math.abs(input.delta),
      };
      let stock: number;
      if (input.delta < 0) {
        const next = input.variantId
          ? await this.inventoryRepo.decrementVariant(input.variantId, line.qty, tx)
          : await this.inventoryRepo.decrementProduct(input.productId, line.qty, tx);
        if (next === null) {
          throw new BadRequestError(
            `Cannot remove ${line.qty} units: that is more than is in stock`,
          );
        }
        stock = next;
      } else {
        stock = input.variantId
          ? await this.inventoryRepo.incrementVariant(input.variantId, line.qty, tx)
          : await this.inventoryRepo.incrementProduct(input.productId, line.qty, tx);
      }

      const productStock = input.variantId
        ? await this.inventoryRepo.syncProductStockFromVariants(input.productId, tx)
        : stock;
      await this.record(
        line,
        input.delta,
        stock,
        { reason: 'ADMIN_ADJUST', adminUserId: actor.adminUserId, note: input.note },
        tx,
      );

      return {
        productId: input.productId,
        variantId: input.variantId,
        stock,
        productStock,
      };
    });
  }

  async findStockMismatches(store?: StoreSlug): Promise<StockMismatch[]> {
    return this.inventoryRepo.findStockMismatches(store);
  }

  /** Resets a product's total to the sum of its variants, with a ledger row. */
  async reconcileProduct(
    productId: string,
    actor: { adminUserId: string | null },
  ): Promise<{ productId: string; before: number; after: number }> {
    return runTransaction(async (tx) => {
      const locked = await this.inventoryRepo.lockProduct(productId, tx);
      if (!locked) throw new NotFoundError('Product not found');
      if (locked.variantCount === 0) {
        throw new BadRequestError(
          'This product has no variants; its stock is not derived from anything',
        );
      }
      const after = await this.inventoryRepo.syncProductStockFromVariants(productId, tx);
      await this.recordExternalChange(
        { productId, variantId: null, before: locked.stock, after },
        {
          reason: 'ADMIN_ADJUST',
          adminUserId: actor.adminUserId,
          note: 'Reconciled product total with the sum of its variants',
        },
        tx,
      );
      return { productId, before: locked.stock, after };
    });
  }

  private async record(
    line: StockLine,
    delta: number,
    balanceAfter: number,
    ctx: MovementContext,
    tx: PrismaTransactionClient,
  ): Promise<void> {
    await this.inventoryRepo.recordMovement(
      {
        productId: line.productId,
        variantId: line.variantId,
        delta,
        balanceAfter,
        reason: ctx.reason,
        store: ctx.store ?? null,
        orderId: ctx.orderId ?? null,
        adminUserId: ctx.adminUserId ?? null,
        note: ctx.note ?? null,
      },
      tx,
    );
  }
}

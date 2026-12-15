import type {
  IInventoryRepository,
  InventoryMovementFilter,
} from '../../../domain/repositories/IInventoryRepository';
import type { IInventoryService } from '../../../domain/services/IInventoryService';
import type { PaginatedResult } from '../../../domain/types/catalog';
import type {
  InventoryMovementEntity,
  MovementContext,
  StockLine,
} from '../../../domain/types/inventory';
import { BadRequestError, NotFoundError } from '../../../utils/errors';
import type { PrismaTransactionClient } from '../../../utils/transaction';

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

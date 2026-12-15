import type { IProductRepository } from '../../../domain/repositories/IProductRepository';
import type { IInventoryService } from '../../../domain/services/IInventoryService';
import type { MovementContext } from '../../../domain/types/inventory';
import type { OrderItemEntity } from '../../../domain/types/order';
import type { PrismaTransactionClient } from '../../../utils/transaction';

/**
 * Puts `qty` units of an order line back into shared stock. Returns a label
 * for the line when it could not be restocked (product deleted, or the
 * purchased variant no longer exists), so the caller can flag it.
 */
export async function restockOrderItem(
  deps: { productRepo: IProductRepository; inventoryService: IInventoryService },
  item: Pick<OrderItemEntity, 'productId' | 'name' | 'size' | 'color'>,
  qty: number,
  ctx: MovementContext,
  tx: PrismaTransactionClient,
): Promise<string | null> {
  if (qty <= 0) return null;

  const product = await deps.productRepo.findById(item.productId, tx);
  if (!product) return item.name;

  const variants = product.variants ?? [];
  if (variants.length === 0) {
    await deps.inventoryService.restock(
      { productId: product.id, variantId: null, qty },
      ctx,
      tx,
    );
    return null;
  }

  const variant = variants.find(
    (v) => v.size === item.size && v.color === item.color,
  );
  if (!variant) {
    // Product.stock is derived from variants, so there is nothing safe to
    // put the units back on.
    return `${item.name} (${[item.size, item.color].filter(Boolean).join(' / ')})`;
  }
  await deps.inventoryService.restock(
    { productId: product.id, variantId: variant.id, qty },
    ctx,
    tx,
  );
  return null;
}

/** Units of each order line already put back by processed refunds. */
export function restockedQtyByItem(
  refunds: Array<{
    status: string;
    restocked: boolean;
    restockItems: Array<{ orderItemId: string; qty: number }>;
  }>,
  include: (r: { status: string; restocked: boolean }) => boolean,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of refunds) {
    if (!include(r)) continue;
    for (const line of r.restockItems) {
      out.set(line.orderItemId, (out.get(line.orderItemId) ?? 0) + line.qty);
    }
  }
  return out;
}

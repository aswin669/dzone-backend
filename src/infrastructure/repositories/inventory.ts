import { InventoryReason as PrismaInventoryReason, Prisma } from '@prisma/client';

import type {
  IInventoryRepository,
  InventoryMovementFilter,
  RecordMovementData,
} from '../../domain/repositories/IInventoryRepository';
import type { PaginatedResult } from '../../domain/types/catalog';
import type {
  InventoryMovementEntity,
  InventoryReason,
} from '../../domain/types/inventory';
import { fromPrismaStore, toPrismaStore } from '../../utils/store';
import type { PrismaTransactionClient } from '../../utils/transaction';
import { prisma } from '../prisma';

type StockRow = { stock: number };

export class InventoryRepository implements IInventoryRepository {
  async decrementProduct(
    productId: string,
    qty: number,
    tx: PrismaTransactionClient,
  ): Promise<number | null> {
    const rows = await tx.$queryRaw<StockRow[]>`
      UPDATE "products"
      SET "stock" = "stock" - ${qty}, "updatedAt" = NOW()
      WHERE "id" = ${productId} AND "stock" >= ${qty}
      RETURNING "stock"`;
    return rows[0]?.stock ?? null;
  }

  async decrementVariant(
    variantId: string,
    qty: number,
    tx: PrismaTransactionClient,
  ): Promise<number | null> {
    const rows = await tx.$queryRaw<StockRow[]>`
      UPDATE "product_variants"
      SET "stock" = "stock" - ${qty}
      WHERE "id" = ${variantId} AND "stock" >= ${qty}
      RETURNING "stock"`;
    return rows[0]?.stock ?? null;
  }

  async incrementProduct(
    productId: string,
    qty: number,
    tx: PrismaTransactionClient,
  ): Promise<number> {
    const row = await tx.product.update({
      where: { id: productId },
      data: { stock: { increment: qty } },
      select: { stock: true },
    });
    return row.stock;
  }

  async incrementVariant(
    variantId: string,
    qty: number,
    tx: PrismaTransactionClient,
  ): Promise<number> {
    const row = await tx.productVariant.update({
      where: { id: variantId },
      data: { stock: { increment: qty } },
      select: { stock: true },
    });
    return row.stock;
  }

  async setProductStock(
    productId: string,
    stock: number,
    tx: PrismaTransactionClient,
  ): Promise<{ before: number; after: number } | null> {
    const locked = await tx.$queryRaw<StockRow[]>`
      SELECT "stock" FROM "products" WHERE "id" = ${productId} FOR UPDATE`;
    if (!locked[0]) return null;
    await tx.product.update({ where: { id: productId }, data: { stock } });
    return { before: locked[0].stock, after: stock };
  }

  async setVariantStock(
    variantId: string,
    stock: number,
    tx: PrismaTransactionClient,
  ): Promise<{ before: number; after: number } | null> {
    const locked = await tx.$queryRaw<StockRow[]>`
      SELECT "stock" FROM "product_variants" WHERE "id" = ${variantId} FOR UPDATE`;
    if (!locked[0]) return null;
    await tx.productVariant.update({ where: { id: variantId }, data: { stock } });
    return { before: locked[0].stock, after: stock };
  }

  async syncProductStockFromVariants(
    productId: string,
    tx: PrismaTransactionClient,
  ): Promise<number> {
    const rows = await tx.$queryRaw<StockRow[]>`
      UPDATE "products" p
      SET "stock" = COALESCE(
            (SELECT SUM(v."stock")::int FROM "product_variants" v WHERE v."productId" = p."id"),
            0),
          "updatedAt" = NOW()
      WHERE p."id" = ${productId}
      RETURNING p."stock" AS "stock"`;
    return rows[0]?.stock ?? 0;
  }

  async recordMovement(
    data: RecordMovementData,
    tx: PrismaTransactionClient,
  ): Promise<void> {
    await tx.inventoryMovement.create({
      data: {
        productId: data.productId,
        variantId: data.variantId,
        delta: data.delta,
        balanceAfter: data.balanceAfter,
        reason: data.reason as PrismaInventoryReason,
        store: data.store ? toPrismaStore(data.store) : null,
        orderId: data.orderId,
        adminUserId: data.adminUserId,
        note: data.note,
      },
    });
  }

  async findMovements(
    filter: InventoryMovementFilter,
  ): Promise<PaginatedResult<InventoryMovementEntity>> {
    const where: Prisma.InventoryMovementWhereInput = {};
    if (filter.productId) where.productId = filter.productId;
    if (filter.orderId) where.orderId = filter.orderId;
    if (filter.reason) {
      where.reason = filter.reason as PrismaInventoryReason;
    }

    const skip = (filter.page - 1) * filter.limit;
    const [rows, total] = await Promise.all([
      prisma.inventoryMovement.findMany({
        where,
        skip,
        take: filter.limit,
        orderBy: { createdAt: 'desc' },
        include: {
          product: { select: { name: true } },
          order: { select: { orderNumber: true } },
          adminUser: { select: { name: true } },
        },
      }),
      prisma.inventoryMovement.count({ where }),
    ]);

    return {
      items: rows.map((row) => ({
        id: row.id,
        productId: row.productId,
        productName: row.product.name,
        variantId: row.variantId,
        delta: row.delta,
        balanceAfter: row.balanceAfter,
        reason: row.reason as InventoryReason,
        store: row.store ? fromPrismaStore(row.store) : null,
        orderId: row.orderId,
        orderNumber: row.order?.orderNumber ?? null,
        adminUserId: row.adminUserId,
        adminName: row.adminUser?.name ?? null,
        note: row.note,
        createdAt: row.createdAt,
      })),
      meta: {
        page: filter.page,
        limit: filter.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / filter.limit)),
      },
    };
  }
}

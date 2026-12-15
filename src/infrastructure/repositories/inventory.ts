import { InventoryReason as PrismaInventoryReason, Prisma } from '@prisma/client';

import type {
  IInventoryRepository,
  InventoryMovementFilter,
  RecordMovementData,
} from '../../domain/repositories/IInventoryRepository';
import type { PaginatedResult, StoreSlug } from '../../domain/types/catalog';
import type {
  InventoryMovementEntity,
  InventoryReason,
  StockListFilter,
  StockMismatch,
  StockRow as StockListRow,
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
    if (filter.store) {
      where.product = { stores: { has: toPrismaStore(filter.store) } };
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

  async listStock(
    filter: StockListFilter,
  ): Promise<PaginatedResult<StockListRow>> {
    const and: Prisma.ProductWhereInput[] = [];
    if (filter.store) and.push({ stores: { has: toPrismaStore(filter.store) } });
    if (filter.search) {
      and.push({
        OR: [
          { name: { contains: filter.search, mode: 'insensitive' } },
          { sku: { contains: filter.search, mode: 'insensitive' } },
          {
            variants: {
              some: { sku: { contains: filter.search, mode: 'insensitive' } },
            },
          },
        ],
      });
    }
    if (filter.level !== 'all') {
      const cap = filter.level === 'out' ? 0 : filter.threshold;
      and.push({
        OR: [
          // A product with variants is judged by its variants only.
          { stock: { lte: cap }, variants: { none: {} } },
          { variants: { some: { stock: { lte: cap } } } },
        ],
      });
    }
    const where: Prisma.ProductWhereInput = and.length ? { AND: and } : {};

    const skip = (filter.page - 1) * filter.limit;
    const [rows, total] = await Promise.all([
      prisma.product.findMany({
        where,
        skip,
        take: filter.limit,
        orderBy: [{ stock: 'asc' }, { name: 'asc' }],
        select: {
          id: true,
          name: true,
          sku: true,
          image: true,
          status: true,
          stores: true,
          stock: true,
          variants: {
            select: { id: true, sku: true, size: true, color: true, stock: true },
            orderBy: [{ size: 'asc' }, { color: 'asc' }],
          },
        },
      }),
      prisma.product.count({ where }),
    ]);

    return {
      items: rows.map((p) => {
        const levels = p.variants.length
          ? p.variants.map((v) => v.stock)
          : [p.stock];
        return {
          productId: p.id,
          name: p.name,
          sku: p.sku,
          image: p.image,
          status: p.status,
          stores: p.stores.map(fromPrismaStore),
          stock: p.stock,
          variants: p.variants,
          low: levels.some((n) => n <= filter.threshold),
          out: levels.some((n) => n <= 0),
        };
      }),
      meta: {
        page: filter.page,
        limit: filter.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / filter.limit)),
      },
    };
  }

  async describeTarget(
    productId: string,
    variantId: string | null,
    tx: PrismaTransactionClient,
  ): Promise<{ variantCount: number; variantOnProduct: boolean } | null> {
    const product = await tx.product.findUnique({
      where: { id: productId },
      select: { variants: { select: { id: true } } },
    });
    if (!product) return null;
    return {
      variantCount: product.variants.length,
      variantOnProduct: variantId
        ? product.variants.some((v) => v.id === variantId)
        : false,
    };
  }

  async findStockMismatches(store?: StoreSlug): Promise<StockMismatch[]> {
    const rows = await prisma.$queryRaw<
      Array<{
        id: string;
        name: string;
        sku: string;
        stock: number;
        variantTotal: number;
        variantCount: number;
      }>
    >`
      SELECT p."id", p."name", p."sku", p."stock",
             COALESCE(SUM(v."stock"), 0)::int AS "variantTotal",
             COUNT(v."id")::int AS "variantCount"
      FROM "products" p
      JOIN "product_variants" v ON v."productId" = p."id"
      GROUP BY p."id"
      HAVING p."stock" <> COALESCE(SUM(v."stock"), 0)
      ORDER BY p."name"`;
    if (rows.length === 0) return [];

    const products = await prisma.product.findMany({
      where: {
        id: { in: rows.map((r) => r.id) },
        ...(store ? { stores: { has: toPrismaStore(store) } } : {}),
      },
      select: { id: true, stores: true },
    });
    const storesById = new Map(
      products.map((p) => [p.id, p.stores.map(fromPrismaStore)]),
    );
    return rows
      .filter((r) => storesById.has(r.id))
      .map((r) => ({
        productId: r.id,
        name: r.name,
        sku: r.sku,
        stores: storesById.get(r.id) ?? [],
        productStock: r.stock,
        variantTotal: r.variantTotal,
        variantCount: r.variantCount,
      }));
  }

  async lockProduct(
    productId: string,
    tx: PrismaTransactionClient,
  ): Promise<{ stock: number; variantCount: number } | null> {
    const locked = await tx.$queryRaw<StockRow[]>`
      SELECT "stock" FROM "products" WHERE "id" = ${productId} FOR UPDATE`;
    if (!locked[0]) return null;
    const variantCount = await tx.productVariant.count({ where: { productId } });
    return { stock: locked[0].stock, variantCount };
  }
}

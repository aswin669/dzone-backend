import { ProductStatus } from '@prisma/client';

import type { IWishlistRepository } from '../../domain/repositories/IWishlistRepository';
import type { StoreSlug } from '../../domain/types/catalog';
import type { WishlistProductItem } from '../../domain/types/wishlist';
import { resolveStoresFromRow, toPrismaStore } from '../../utils/store';
import type { PrismaTransactionClient } from '../../utils/transaction';
import { prisma } from '../prisma';

export class WishlistRepository implements IWishlistRepository {
  async findActiveByUser(
    userId: string,
    store?: StoreSlug,
  ): Promise<WishlistProductItem[]> {
    const items = await prisma.wishlistItem.findMany({
      where: {
        userId,
        product: {
          status: ProductStatus.Active,
          ...(store ? { stores: { has: toPrismaStore(store) } } : {}),
        },
      },
      include: {
        product: {
          select: {
            id: true,
            store: true,
            stores: true,
            name: true,
            slug: true,
            price: true,
            oldPrice: true,
            discount: true,
            image: true,
            stock: true,
            sizes: true,
            colors: true,
            tag: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return items.map((i) => ({
      wishlistItemId: i.id,
      addedAt: i.createdAt,
      id: i.product.id,
      store: resolveStoresFromRow(i.product.stores, i.product.store)[0],
      name: i.product.name,
      slug: i.product.slug,
      price: Number(i.product.price),
      oldPrice: i.product.oldPrice !== null ? Number(i.product.oldPrice) : null,
      discount: i.product.discount,
      image: i.product.image,
      stock: i.product.stock,
      sizes: i.product.sizes,
      colors: i.product.colors,
      tag: i.product.tag,
    }));
  }

  async findProductIdsByUser(userId: string): Promise<string[]> {
    const rows = await prisma.wishlistItem.findMany({
      where: { userId },
      select: { productId: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => r.productId);
  }

  async findItemId(
    userId: string,
    productId: string,
    tx?: PrismaTransactionClient,
  ): Promise<string | null> {
    const client = tx ?? prisma;
    const row = await client.wishlistItem.findUnique({
      where: { userId_productId: { userId, productId } },
      select: { id: true },
    });
    return row ? row.id : null;
  }

  async add(
    userId: string,
    productId: string,
    tx?: PrismaTransactionClient,
  ): Promise<void> {
    const client = tx ?? prisma;
    await client.wishlistItem.create({
      data: { userId, productId },
    });
  }

  async deleteById(id: string, tx?: PrismaTransactionClient): Promise<void> {
    const client = tx ?? prisma;
    await client.wishlistItem.delete({ where: { id } });
  }

  async deleteByUserAndProduct(
    userId: string,
    productId: string,
  ): Promise<void> {
    await prisma.wishlistItem.deleteMany({
      where: { userId, productId },
    });
  }

  async syncMany(userId: string, productIds: string[]): Promise<void> {
    if (productIds.length === 0) return;

    const validProducts = await prisma.product.findMany({
      where: { id: { in: productIds } },
      select: { id: true },
    });
    if (validProducts.length === 0) return;

    await prisma.wishlistItem.createMany({
      data: validProducts.map((p) => ({ userId, productId: p.id })),
      skipDuplicates: true,
    });
  }
}

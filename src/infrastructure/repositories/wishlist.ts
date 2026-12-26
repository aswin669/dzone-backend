import { ProductStatus } from '@prisma/client';

import type { IWishlistRepository } from '../../domain/repositories/IWishlistRepository';
import type { StoreSlug } from '../../domain/types/catalog';
import type { WishlistProductItem } from '../../domain/types/wishlist';
import {
  primaryStoreFromRow,
  resolveStoresFromRow,
  toPrismaStore,
} from '../../utils/store';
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
        ...(store ? { store: toPrismaStore(store) } : {}),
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
      // Without a storefront: every wishlist, each product once.
      distinct: ['productId'],
    });

    return items.map((i) => ({
      wishlistItemId: i.id,
      addedAt: i.createdAt,
      id: i.product.id,
      store: primaryStoreFromRow(i.product.stores, i.product.store),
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

  async findProductIdsByUser(
    userId: string,
    store?: StoreSlug,
  ): Promise<string[]> {
    const rows = await prisma.wishlistItem.findMany({
      where: { userId, ...(store ? { store: toPrismaStore(store) } : {}) },
      select: { productId: true },
      orderBy: { createdAt: 'desc' },
      distinct: ['productId'],
    });
    return rows.map((r) => r.productId);
  }

  async add(
    userId: string,
    productId: string,
    stores: StoreSlug[],
    tx?: PrismaTransactionClient,
  ): Promise<void> {
    const client = tx ?? prisma;
    await client.wishlistItem.createMany({
      data: stores.map((s) => ({ userId, productId, store: toPrismaStore(s) })),
      skipDuplicates: true,
    });
  }

  async remove(
    userId: string,
    productId: string,
    store?: StoreSlug,
    tx?: PrismaTransactionClient,
  ): Promise<number> {
    const client = tx ?? prisma;
    const { count } = await client.wishlistItem.deleteMany({
      where: {
        userId,
        productId,
        ...(store ? { store: toPrismaStore(store) } : {}),
      },
    });
    return count;
  }

  async syncMany(
    userId: string,
    productIds: string[],
    store?: StoreSlug,
  ): Promise<void> {
    if (productIds.length === 0) return;

    const products = await prisma.product.findMany({
      where: { id: { in: productIds } },
      select: { id: true, store: true, stores: true },
    });
    const data = products.flatMap((p) => {
      const sold = resolveStoresFromRow(p.stores, p.store);
      const targets = store ? sold.filter((s) => s === store) : sold;
      return targets.map((s) => ({
        userId,
        productId: p.id,
        store: toPrismaStore(s),
      }));
    });
    if (data.length === 0) return;

    await prisma.wishlistItem.createMany({ data, skipDuplicates: true });
  }
}

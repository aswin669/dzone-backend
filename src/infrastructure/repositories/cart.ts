import { CartItem, Product, ProductVariant } from '@prisma/client';

import type {
  ICartRepository,
  StoredCartItem,
} from '../../domain/repositories/ICartRepository';
import type {
  CartEntity,
  CartIdentity,
  CartItemEntity,
} from '../../domain/types/cart';
import type { StoreSlug } from '../../domain/types/catalog';
import {
  offerFor,
  type SaleOffers,
  salePrice,
  withSalePrice,
} from '../../utils/salePricing';
import {
  fromPrismaStore,
  primaryStoreFromRow,
  resolveStoresFromRow,
  toPrismaStore,
} from '../../utils/store';
import type { PrismaTransactionClient } from '../../utils/transaction';
import { prisma } from '../prisma';
import { loadSaleOffers } from './saleOffers';

type HydratedCartItemRow = CartItem & {
  product: Product & { variants: ProductVariant[] };
};

function mapCartItem(
  row: HydratedCartItemRow,
  offers: SaleOffers,
  viewing?: StoreSlug,
): CartItemEntity {
  const product = row.product;
  const stores = resolveStoresFromRow(product.stores, product.store);
  // Priced as the storefront that will take the order prices it.
  const originStore = row.originStore ? fromPrismaStore(row.originStore) : null;
  const store = viewing ?? originStore ?? stores[0];
  const variants = product.variants ?? [];
  let unitPrice = Number(product.price);
  let availableStock = product.stock;

  if (variants.length > 0 && (row.size !== null || row.color !== null)) {
    const matched = variants.find(
      (v) =>
        (row.size === null || v.size === row.size) &&
        (row.color === null || v.color === row.color),
    );
    if (matched) {
      availableStock = matched.stock;
      if (matched.price !== null) {
        unitPrice = Number(matched.price);
      }
    } else {
      availableStock = 0;
    }
  }

  unitPrice = salePrice(unitPrice, Number(product.price), offerFor(offers, store, product.id));
  const shown = withSalePrice(
    {
      id: product.id,
      price: Number(product.price),
      oldPrice: product.oldPrice !== null ? Number(product.oldPrice) : null,
      discount: product.discount,
    },
    store,
    offers,
  );

  if (product.status !== 'Active') {
    availableStock = 0;
  }

  const lineTotal = Number((unitPrice * row.qty).toFixed(2));

  return {
    id: row.id,
    cartId: row.cartId,
    productId: row.productId,
    size: row.size,
    color: row.color,
    qty: row.qty,
    originStore,
    unitPrice,
    lineTotal,
    availableStock,
    inStock: availableStock >= row.qty && row.qty > 0,
    product: {
      id: product.id,
      store: primaryStoreFromRow(product.stores, product.store),
      stores,
      name: product.name,
      slug: product.slug,
      image: product.image,
      price: shown.price,
      oldPrice: shown.oldPrice,
      discount: shown.discount,
      status: product.status,
    },
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class CartRepository implements ICartRepository {
  async findCartId(
    identity: CartIdentity,
    tx?: PrismaTransactionClient,
  ): Promise<string | null> {
    const client = tx ?? prisma;
    if (identity.userId) {
      const cart = await client.cart.findUnique({
        where: { userId: identity.userId },
        select: { id: true },
      });
      return cart ? cart.id : null;
    }
    if (identity.guestId) {
      const cart = await client.cart.findUnique({
        where: { guestId: identity.guestId },
        select: { id: true },
      });
      return cart ? cart.id : null;
    }
    return null;
  }

  async findOrCreateCartId(
    identity: CartIdentity,
    tx?: PrismaTransactionClient,
  ): Promise<string> {
    const client = tx ?? prisma;
    const owner = identity.userId
      ? { userId: identity.userId }
      : { guestId: identity.guestId! };
    // Writing the row locks it until the transaction ends, so two quick
    // clicks add to one line in turn instead of overwriting each other.
    const cart = await client.cart.upsert({
      where: owner,
      create: owner,
      update: { updatedAt: new Date() },
      select: { id: true },
    });
    return cart.id;
  }

  async getHydratedCart(
    identity: CartIdentity,
    store?: StoreSlug,
    tx?: PrismaTransactionClient,
  ): Promise<CartEntity> {
    const client = tx ?? prisma;
    const offersLoad = loadSaleOffers(store, tx);
    const cartLoad = identity.userId
      ? client.cart.findUnique({
          where: { userId: identity.userId },
          include: {
            items: {
              include: { product: { include: { variants: true } } },
              orderBy: { createdAt: 'asc' },
            },
          },
        })
      : identity.guestId
        ? client.cart.findUnique({
            where: { guestId: identity.guestId },
            include: {
              items: {
                include: { product: { include: { variants: true } } },
                orderBy: { createdAt: 'asc' },
              },
            },
          })
        : null;
    const [cart, offers] = await Promise.all([cartLoad, offersLoad]);

    if (!cart) {
      return {
        id: null,
        userId: identity.userId,
        guestId: identity.guestId,
        items: [],
        itemCount: 0,
        subtotal: 0,
        storeSubtotals: { 'd-zone': 0, 'dream-moto': 0, 'dream-decore': 0 },
      };
    }

    const mapped = cart.items.map((i) => mapCartItem(i, offers, store));
    // Each storefront has its own cart: the items added there. Older items
    // with no recorded storefront show wherever the product is sold.
    const filtered = store
      ? mapped.filter(
          (i) =>
            i.product.stores.includes(store) &&
            (i.originStore === null || i.originStore === store),
        )
      : mapped;

    const storeSubtotals = { 'd-zone': 0, 'dream-moto': 0, 'dream-decore': 0 };
    for (const item of filtered) {
      // Viewing one storefront: attribute to it. Otherwise: the storefront
      // the item was added from, if the product is still sold there, else
      // its primary storefront. Items on no storefront are not attributed.
      const origin =
        item.originStore && item.product.stores.includes(item.originStore)
          ? item.originStore
          : null;
      const bucket = store ?? origin ?? item.product.store;
      if (!bucket) continue;
      storeSubtotals[bucket] = Number(
        (storeSubtotals[bucket] + item.lineTotal).toFixed(2),
      );
    }

    const subtotal = Number(
      filtered.reduce((sum, i) => sum + i.lineTotal, 0).toFixed(2),
    );
    const itemCount = filtered.reduce((sum, i) => sum + i.qty, 0);

    return {
      id: cart.id,
      userId: cart.userId,
      guestId: cart.guestId,
      items: filtered,
      itemCount,
      subtotal,
      storeSubtotals,
    };
  }

  async findItemById(
    itemId: string,
    cartId: string,
    tx?: PrismaTransactionClient,
  ): Promise<StoredCartItem | null> {
    const client = tx ?? prisma;
    return client.cartItem.findFirst({
      where: { id: itemId, cartId },
      select: {
        id: true,
        cartId: true,
        productId: true,
        size: true,
        color: true,
        qty: true,
        originStore: true,
      },
    });
  }

  async findItemByKey(
    cartId: string,
    productId: string,
    size: string | null,
    color: string | null,
    store?: StoreSlug,
    tx?: PrismaTransactionClient,
  ): Promise<StoredCartItem | null> {
    const client = tx ?? prisma;
    return client.cartItem.findFirst({
      where: {
        cartId,
        productId,
        size,
        color,
        ...(store
          ? { OR: [{ originStore: toPrismaStore(store) }, { originStore: null }] }
          : {}),
      },
      // The storefront's own line before one with no storefront.
      orderBy: { originStore: { sort: 'asc', nulls: 'last' } },
      select: {
        id: true,
        cartId: true,
        productId: true,
        size: true,
        color: true,
        qty: true,
        originStore: true,
      },
    });
  }

  async createItem(
    data: {
      cartId: string;
      productId: string;
      size: string | null;
      color: string | null;
      qty: number;
      originStore?: StoreSlug | null;
    },
    tx?: PrismaTransactionClient,
  ): Promise<StoredCartItem> {
    const client = tx ?? prisma;
    const { originStore, ...rest } = data;
    return client.cartItem.create({
      data: {
        ...rest,
        originStore: originStore ? toPrismaStore(originStore) : null,
      },
      select: {
        id: true,
        cartId: true,
        productId: true,
        size: true,
        color: true,
        qty: true,
        originStore: true,
      },
    });
  }

  async updateItemQty(
    itemId: string,
    qty: number,
    tx?: PrismaTransactionClient,
    originStore?: StoreSlug,
  ): Promise<StoredCartItem> {
    const client = tx ?? prisma;
    return client.cartItem.update({
      where: { id: itemId },
      data: {
        qty,
        ...(originStore ? { originStore: toPrismaStore(originStore) } : {}),
      },
      select: {
        id: true,
        cartId: true,
        productId: true,
        size: true,
        color: true,
        qty: true,
        originStore: true,
      },
    });
  }

  async deleteItem(itemId: string, tx?: PrismaTransactionClient): Promise<void> {
    const client = tx ?? prisma;
    await client.cartItem.delete({ where: { id: itemId } });
  }

  async clearCart(
    cartId: string,
    store?: StoreSlug,
    tx?: PrismaTransactionClient,
  ): Promise<void> {
    const client = tx ?? prisma;
    const slug = store ? toPrismaStore(store) : null;
    await client.cartItem.deleteMany({
      where: {
        cartId,
        ...(slug
          ? {
              OR: [
                { originStore: slug },
                { originStore: null, product: { stores: { has: slug } } },
              ],
            }
          : {}),
      },
    });
  }

  async deleteCart(cartId: string, tx?: PrismaTransactionClient): Promise<void> {
    const client = tx ?? prisma;
    await client.cart.delete({ where: { id: cartId } });
  }

  async listRawItems(
    cartId: string,
    tx?: PrismaTransactionClient,
  ): Promise<StoredCartItem[]> {
    const client = tx ?? prisma;
    return client.cartItem.findMany({
      where: { cartId },
      select: {
        id: true,
        cartId: true,
        productId: true,
        size: true,
        color: true,
        qty: true,
        originStore: true,
      },
    });
  }
}

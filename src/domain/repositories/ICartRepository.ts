import type { StoreType } from '@prisma/client';

import type { PrismaTransactionClient } from '../../utils/transaction';
import type { CartEntity, CartIdentity } from '../types/cart';
import type { StoreSlug } from '../types/catalog';

export interface StoredCartItem {
  id: string;
  cartId: string;
  productId: string;
  size: string | null;
  color: string | null;
  qty: number;
  originStore: StoreType | null;
}

export interface ICartRepository {
  getHydratedCart(
    identity: CartIdentity,
    store?: StoreSlug,
    tx?: PrismaTransactionClient,
  ): Promise<CartEntity>;
  findCartId(
    identity: CartIdentity,
    tx?: PrismaTransactionClient,
  ): Promise<string | null>;
  findOrCreateCartId(
    identity: CartIdentity,
    tx?: PrismaTransactionClient,
  ): Promise<string>;
  findItemById(
    itemId: string,
    cartId: string,
    tx?: PrismaTransactionClient,
  ): Promise<StoredCartItem | null>;
  findItemByKey(
    cartId: string,
    productId: string,
    size: string | null,
    color: string | null,
    /** Only a line of this storefront (or one with no storefront yet). */
    store?: StoreSlug,
    tx?: PrismaTransactionClient,
  ): Promise<StoredCartItem | null>;
  createItem(
    data: {
      cartId: string;
      productId: string;
      size: string | null;
      color: string | null;
      qty: number;
      originStore?: StoreSlug | null;
    },
    tx?: PrismaTransactionClient,
  ): Promise<StoredCartItem>;
  updateItemQty(
    itemId: string,
    qty: number,
    tx?: PrismaTransactionClient,
    /** Also files the line under this storefront. */
    originStore?: StoreSlug,
  ): Promise<StoredCartItem>;
  deleteItem(itemId: string, tx?: PrismaTransactionClient): Promise<void>;
  /** Empties the cart, or only one storefront's part of it. */
  clearCart(
    cartId: string,
    store?: StoreSlug,
    tx?: PrismaTransactionClient,
  ): Promise<void>;
  deleteCart(cartId: string, tx?: PrismaTransactionClient): Promise<void>;
  listRawItems(
    cartId: string,
    tx?: PrismaTransactionClient,
  ): Promise<StoredCartItem[]>;
}

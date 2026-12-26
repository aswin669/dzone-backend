import type { PrismaTransactionClient } from '../../utils/transaction';
import type { StoreSlug } from '../types/catalog';
import type { WishlistProductItem } from '../types/wishlist';

export interface IWishlistRepository {
  findActiveByUser(
    userId: string,
    store?: StoreSlug,
  ): Promise<WishlistProductItem[]>;
  findProductIdsByUser(userId: string, store?: StoreSlug): Promise<string[]>;
  /** Saves the product to the wishlists of these storefronts. */
  add(
    userId: string,
    productId: string,
    stores: StoreSlug[],
    tx?: PrismaTransactionClient,
  ): Promise<void>;
  /** Removes it from one storefront's wishlist, or from all; returns how many. */
  remove(
    userId: string,
    productId: string,
    store?: StoreSlug,
    tx?: PrismaTransactionClient,
  ): Promise<number>;
  syncMany(
    userId: string,
    productIds: string[],
    store?: StoreSlug,
  ): Promise<void>;
}

import type { PrismaTransactionClient } from '../../utils/transaction';
import type { StoreSlug } from '../types/catalog';
import type { WishlistProductItem } from '../types/wishlist';

export interface IWishlistRepository {
  findActiveByUser(
    userId: string,
    store?: StoreSlug,
  ): Promise<WishlistProductItem[]>;
  findProductIdsByUser(userId: string): Promise<string[]>;
  findItemId(
    userId: string,
    productId: string,
    tx?: PrismaTransactionClient,
  ): Promise<string | null>;
  add(
    userId: string,
    productId: string,
    tx?: PrismaTransactionClient,
  ): Promise<void>;
  deleteById(id: string, tx?: PrismaTransactionClient): Promise<void>;
  deleteByUserAndProduct(userId: string, productId: string): Promise<void>;
  syncMany(userId: string, productIds: string[]): Promise<void>;
}

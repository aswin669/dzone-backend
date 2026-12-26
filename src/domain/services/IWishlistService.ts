import type { StoreSlug } from '../types/catalog';
import type {
  WishlistProductItem,
  WishlistToggleResult,
} from '../types/wishlist';

export interface IWishlistService {
  getWishlist(
    userId: string,
    store?: StoreSlug,
  ): Promise<WishlistProductItem[]>;
  toggleWishlist(
    userId: string,
    productId: string,
    store?: StoreSlug,
  ): Promise<WishlistToggleResult>;
  removeWishlistItem(
    userId: string,
    productId: string,
    store?: StoreSlug,
  ): Promise<void>;
  syncWishlist(
    userId: string,
    productIds: string[],
    store?: StoreSlug,
  ): Promise<string[]>;
}

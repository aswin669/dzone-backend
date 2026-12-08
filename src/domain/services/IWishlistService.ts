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
  ): Promise<WishlistToggleResult>;
  removeWishlistItem(userId: string, productId: string): Promise<void>;
  syncWishlist(userId: string, productIds: string[]): Promise<string[]>;
}

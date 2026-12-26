import type { IProductRepository } from '../../../domain/repositories/IProductRepository';
import type { IWishlistRepository } from '../../../domain/repositories/IWishlistRepository';
import type { IWishlistService } from '../../../domain/services/IWishlistService';
import type { StoreSlug } from '../../../domain/types/catalog';
import type {
  WishlistProductItem,
  WishlistToggleResult,
} from '../../../domain/types/wishlist';
import { BadRequestError, NotFoundError } from '../../../utils/errors';
import { runTransaction } from '../../../utils/transaction';

export class WishlistService implements IWishlistService {
  constructor(
    private readonly wishlistRepo: IWishlistRepository,
    private readonly productRepo: IProductRepository,
  ) {}

  async getWishlist(
    userId: string,
    store?: StoreSlug,
  ): Promise<WishlistProductItem[]> {
    return this.wishlistRepo.findActiveByUser(userId, store);
  }

  async toggleWishlist(
    userId: string,
    productId: string,
    store?: StoreSlug,
  ): Promise<WishlistToggleResult> {
    const product = await this.productRepo.findById(productId);
    if (!product) {
      throw new NotFoundError('Product not found');
    }

    return runTransaction(async (tx) => {
      const removed = await this.wishlistRepo.remove(
        userId,
        productId,
        store,
        tx,
      );
      if (removed > 0) return { wishlisted: false, productId };

      if (store && !product.stores.includes(store)) {
        throw new BadRequestError(
          `"${product.name}" is not available on this storefront`,
        );
      }
      // Without a storefront: save it on every storefront that sells it.
      await this.wishlistRepo.add(
        userId,
        productId,
        store ? [store] : product.stores,
        tx,
      );
      return { wishlisted: true, productId };
    });
  }

  async removeWishlistItem(
    userId: string,
    productId: string,
    store?: StoreSlug,
  ): Promise<void> {
    await this.wishlistRepo.remove(userId, productId, store);
  }

  async syncWishlist(
    userId: string,
    productIds: string[],
    store?: StoreSlug,
  ): Promise<string[]> {
    await this.wishlistRepo.syncMany(userId, productIds, store);
    return this.wishlistRepo.findProductIdsByUser(userId, store);
  }
}

import type { IProductRepository } from '../../../domain/repositories/IProductRepository';
import type { IWishlistRepository } from '../../../domain/repositories/IWishlistRepository';
import type { IWishlistService } from '../../../domain/services/IWishlistService';
import type { StoreSlug } from '../../../domain/types/catalog';
import type {
  WishlistProductItem,
  WishlistToggleResult,
} from '../../../domain/types/wishlist';
import { NotFoundError } from '../../../utils/errors';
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
  ): Promise<WishlistToggleResult> {
    const product = await this.productRepo.findById(productId);
    if (!product) {
      throw new NotFoundError('Product not found');
    }

    return runTransaction(async (tx) => {
      const existingId = await this.wishlistRepo.findItemId(
        userId,
        productId,
        tx,
      );
      if (existingId) {
        await this.wishlistRepo.deleteById(existingId, tx);
        return { wishlisted: false, productId };
      }

      await this.wishlistRepo.add(userId, productId, tx);
      return { wishlisted: true, productId };
    });
  }

  async removeWishlistItem(userId: string, productId: string): Promise<void> {
    await this.wishlistRepo.deleteByUserAndProduct(userId, productId);
  }

  async syncWishlist(userId: string, productIds: string[]): Promise<string[]> {
    await this.wishlistRepo.syncMany(userId, productIds);
    return this.wishlistRepo.findProductIdsByUser(userId);
  }
}

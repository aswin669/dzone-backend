import type { IMarketingRepository } from '../../../domain/repositories/IMarketingRepository';
import type { IProductRepository } from '../../../domain/repositories/IProductRepository';
import type { IWishlistRepository } from '../../../domain/repositories/IWishlistRepository';
import type { IWishlistService } from '../../../domain/services/IWishlistService';
import type { StoreSlug } from '../../../domain/types/catalog';
import type {
  WishlistProductItem,
  WishlistToggleResult,
} from '../../../domain/types/wishlist';
import { BadRequestError, NotFoundError } from '../../../utils/errors';
import { withSalePrice } from '../../../utils/salePricing';
import { runTransaction } from '../../../utils/transaction';

export class WishlistService implements IWishlistService {
  constructor(
    private readonly wishlistRepo: IWishlistRepository,
    private readonly productRepo: IProductRepository,
    private readonly marketingRepo: Pick<IMarketingRepository, 'findSaleOffers'>,
  ) {}

  async getWishlist(
    userId: string,
    store?: StoreSlug,
  ): Promise<WishlistProductItem[]> {
    if (!store) return this.wishlistRepo.findActiveByUser(userId);
    const [items, offers] = await Promise.all([
      this.wishlistRepo.findActiveByUser(userId, store),
      this.marketingRepo.findSaleOffers(store),
    ]);
    return items.map((i) => withSalePrice(i, store, offers));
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

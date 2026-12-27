import type { IMarketingRepository } from '../../../domain/repositories/IMarketingRepository';
import type { IProductRepository } from '../../../domain/repositories/IProductRepository';
import type {
  CheckStockItemInput,
  CheckStockItemResult,
  CheckStockResult,
  IStorefrontProductService,
  StorefrontProductListInput,
} from '../../../domain/services/IStorefrontProductService';
import type {
  PaginatedResult,
  ProductEntity,
  StoreSlug,
} from '../../../domain/types/catalog';
import { NotFoundError } from '../../../utils/errors';
import { withSalePrice } from '../../../utils/salePricing';

export class StorefrontProductService implements IStorefrontProductService {
  constructor(
    private readonly productRepo: IProductRepository,
    private readonly marketingRepo: Pick<IMarketingRepository, 'findSaleOffers'>,
  ) {}

  /** Sales belong to a storefront; without one, normal prices are shown. */
  private async priced(
    load: Promise<ProductEntity[]>,
    store: StoreSlug | undefined,
  ): Promise<ProductEntity[]> {
    if (!store) return load;
    const [products, offers] = await Promise.all([
      load,
      this.marketingRepo.findSaleOffers(store),
    ]);
    return products.map((p) => withSalePrice(p, store, offers));
  }

  async listActive(
    input: StorefrontProductListInput,
  ): Promise<PaginatedResult<ProductEntity>> {
    const found = this.productRepo.findStorefrontMany({
      store: input.store,
      category: input.category,
      search: input.search,
      minPrice: input.minPrice,
      maxPrice: input.maxPrice,
      isFeatured: input.isFeatured,
      isBestseller: input.isBestseller,
      isNewArrival: input.isNewArrival,
      sort: input.sort ?? 'newest',
      page: input.page ?? 1,
      limit: input.limit ?? 20,
    });
    const items = await this.priced(found.then((r) => r.items), input.store);
    return { ...(await found), items };
  }

  async getBestsellers(limit = 12, store?: StoreSlug): Promise<ProductEntity[]> {
    return this.priced(this.productRepo.findBestsellers(limit, store), store);
  }

  async getActiveByIdOrSlug(
    idOrSlug: string,
    store?: StoreSlug,
  ): Promise<ProductEntity> {
    const [product] = await this.priced(
      this.productRepo
        .findActiveByIdOrSlug(idOrSlug, store)
        .then((p) => (p ? [p] : [])),
      store,
    );
    if (!product) {
      throw new NotFoundError('Product not found');
    }
    return product;
  }

  async checkStock(items: CheckStockItemInput[]): Promise<CheckStockResult> {
    const uniqueIds = Array.from(new Set(items.map((item) => item.productId)));
    const products = await this.productRepo.findByIds(uniqueIds);
    const productMap = new Map(products.map((p) => [p.id, p]));

    const results: CheckStockItemResult[] = items.map((item) => {
      const product = productMap.get(item.productId);
      const reqSize = item.size ?? null;
      const reqColor = item.color ?? null;

      if (!product || product.status !== 'Active') {
        return {
          productId: item.productId,
          size: reqSize,
          color: reqColor,
          requestedQty: item.qty,
          availableStock: 0,
          available: false,
          reason: !product ? 'Product not found' : 'Product is not active',
        };
      }

      const variants = product.variants ?? [];
      if (variants.length > 0 && (reqSize !== null || reqColor !== null)) {
        const matched = variants.find(
          (v) =>
            (reqSize === null || v.size === reqSize) &&
            (reqColor === null || v.color === reqColor),
        );

        if (!matched) {
          return {
            productId: item.productId,
            size: reqSize,
            color: reqColor,
            requestedQty: item.qty,
            availableStock: 0,
            available: false,
            reason: 'Requested variant not found',
          };
        }

        const available = matched.stock >= item.qty;
        return {
          productId: item.productId,
          size: reqSize,
          color: reqColor,
          requestedQty: item.qty,
          availableStock: matched.stock,
          available,
          ...(available ? {} : { reason: 'Insufficient variant stock' }),
        };
      }

      const available = product.stock >= item.qty;
      return {
        productId: item.productId,
        size: reqSize,
        color: reqColor,
        requestedQty: item.qty,
        availableStock: product.stock,
        available,
        ...(available ? {} : { reason: 'Insufficient stock' }),
      };
    });

    return {
      allAvailable: results.every((r) => r.available),
      items: results,
    };
  }
}

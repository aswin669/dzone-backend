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

export class StorefrontProductService implements IStorefrontProductService {
  constructor(private readonly productRepo: IProductRepository) {}

  async listActive(
    input: StorefrontProductListInput,
  ): Promise<PaginatedResult<ProductEntity>> {
    return this.productRepo.findStorefrontMany({
      store: input.store,
      category: input.category,
      subcategory: input.subcategory,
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
  }

  async getBestsellers(limit = 12, store?: StoreSlug): Promise<ProductEntity[]> {
    return this.productRepo.findBestsellers(limit, store);
  }

  async getActiveByIdOrSlug(
    idOrSlug: string,
    store?: StoreSlug,
  ): Promise<ProductEntity> {
    const product = await this.productRepo.findActiveByIdOrSlug(
      idOrSlug,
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

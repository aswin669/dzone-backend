import type {
  PaginatedResult,
  ProductEntity,
  ProductSort,
  StoreSlug,
} from '../types/catalog';

export interface StorefrontProductListInput {
  store?: StoreSlug;
  category?: string;
  subcategory?: string;
  search?: string;
  minPrice?: number;
  maxPrice?: number;
  isFeatured?: boolean;
  isBestseller?: boolean;
  isNewArrival?: boolean;
  sort?: ProductSort;
  page?: number;
  limit?: number;
}

export interface CheckStockItemInput {
  productId: string;
  size?: string | null;
  color?: string | null;
  qty: number;
}

export interface CheckStockItemResult {
  productId: string;
  size: string | null;
  color: string | null;
  requestedQty: number;
  availableStock: number;
  available: boolean;
  reason?: string;
}

export interface CheckStockResult {
  allAvailable: boolean;
  items: CheckStockItemResult[];
}

export interface IStorefrontProductService {
  listActive(
    input: StorefrontProductListInput,
  ): Promise<PaginatedResult<ProductEntity>>;
  getBestsellers(limit?: number, store?: StoreSlug): Promise<ProductEntity[]>;
  getActiveByIdOrSlug(
    idOrSlug: string,
    store?: StoreSlug,
  ): Promise<ProductEntity>;
  checkStock(items: CheckStockItemInput[]): Promise<CheckStockResult>;
}

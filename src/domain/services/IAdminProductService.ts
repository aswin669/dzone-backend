import type {
  LowStockItem,
  ProductVariantInput,
} from '../repositories/IProductRepository';
import type {
  PaginatedResult,
  ProductDimensions,
  ProductEntity,
  ProductPlacementInput,
  ProductStatus,
  StoreSlug,
} from '../types/catalog';

export interface AdminProductListInput {
  store?: StoreSlug;
  categoryId?: string;
  subcategory?: string;
  subcategoryId?: string;
  stock?: 'in' | 'low' | 'out';
  status?: ProductStatus;
  isFeatured?: boolean;
  isBestseller?: boolean;
  isNewArrival?: boolean;
  lowStock?: boolean;
  lowStockThreshold?: number;
  search?: string;
  page?: number;
  limit?: number;
}

export interface CreateProductInput {
  store?: StoreSlug;
  stores?: StoreSlug[];
  /** Main category; also used for any ticked storefront without a placement. */
  categoryId: string;
  /** A category per storefront. */
  placements?: ProductPlacementInput[];
  subcategoryId?: string | null;
  subcategory?: string | null;
  name: string;
  slug: string;
  sku: string;
  price: number;
  oldPrice?: number | null;
  discount?: number | null;
  stock?: number;
  status?: ProductStatus;
  isFeatured?: boolean;
  isBestseller?: boolean;
  isNewArrival?: boolean;
  tag?: string | null;
  image: string;
  gallery?: string[];
  description?: string | null;
  specs?: Record<string, string> | null;
  sizes?: string[];
  colors?: string[];
  weight?: string | null;
  dimensions?: ProductDimensions | null;
  shippingWeightGrams?: number | null;
  packageLengthCm?: number | null;
  packageWidthCm?: number | null;
  packageHeightCm?: number | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  variants?: ProductVariantInput[];
}

export interface UpdateProductInput {
  store?: StoreSlug;
  stores?: StoreSlug[];
  categoryId?: string;
  /** Replaces all per-storefront categories when sent. */
  placements?: ProductPlacementInput[];
  subcategoryId?: string | null;
  subcategory?: string | null;
  name?: string;
  slug?: string;
  sku?: string;
  price?: number;
  oldPrice?: number | null;
  discount?: number | null;
  stock?: number;
  status?: ProductStatus;
  isFeatured?: boolean;
  isBestseller?: boolean;
  isNewArrival?: boolean;
  tag?: string | null;
  image?: string;
  gallery?: string[];
  description?: string | null;
  specs?: Record<string, string> | null;
  sizes?: string[];
  colors?: string[];
  weight?: string | null;
  dimensions?: ProductDimensions | null;
  shippingWeightGrams?: number | null;
  packageLengthCm?: number | null;
  packageWidthCm?: number | null;
  packageHeightCm?: number | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  variants?: ProductVariantInput[];
}

export interface StorefrontChangeInput {
  add: StoreSlug[];
  remove: StoreSlug[];
}

export interface BulkStorefrontChangeResult {
  updated: ProductEntity[];
}

export interface UpdateProductStatusInput {
  status?: ProductStatus;
  isFeatured?: boolean;
}

export interface QuickStockUpdateInput {
  variantId?: string;
  stock: number;
}

/** The admin performing a change; recorded in the inventory ledger. */
export interface AdminActor {
  adminUserId: string | null;
}

export interface IAdminProductService {
  list(input: AdminProductListInput): Promise<PaginatedResult<ProductEntity>>;
  getById(id: string): Promise<ProductEntity>;
  create(
    input: CreateProductInput,
    actor?: AdminActor,
  ): Promise<ProductEntity>;
  update(
    id: string,
    input: UpdateProductInput,
    actor?: AdminActor,
  ): Promise<ProductEntity>;
  updateStatus(
    id: string,
    input: UpdateProductStatusInput,
  ): Promise<ProductEntity>;
  updateStock(
    id: string,
    input: QuickStockUpdateInput,
    actor?: AdminActor,
  ): Promise<ProductEntity>;
  /**
   * Adds/removes storefronts without touching anything else. Removing never
   * deletes the product; it only hides it on those storefronts.
   */
  updateStorefronts(
    id: string,
    change: StorefrontChangeInput,
  ): Promise<ProductEntity>;
  /** All-or-nothing: if any product cannot change, none do. */
  bulkUpdateStorefronts(
    productIds: string[],
    change: StorefrontChangeInput,
  ): Promise<BulkStorefrontChangeResult>;
  getLowStock(threshold: number, store?: StoreSlug): Promise<LowStockItem[]>;
  delete(id: string): Promise<void>;
}

import type { PrismaTransactionClient } from '../../utils/transaction';
import type {
  PaginatedResult,
  ProductDimensions,
  ProductEntity,
  ProductPlacementInput,
  ProductSort,
  ProductStatus,
  ProductVariantEntity,
  StoreSlug,
} from '../types/catalog';

export interface AdminProductFilter {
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
  page: number;
  limit: number;
}

export interface StorefrontProductFilter {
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
  page: number;
  limit: number;
}

export interface ProductVariantInput {
  id?: string;
  size?: string | null;
  color?: string | null;
  sku?: string | null;
  price?: number | null;
  stock: number;
}

export interface CreateProductData {
  stores: StoreSlug[];
  categoryId: string;
  subcategoryId?: string | null;
  subcategory?: string | null;
  name: string;
  slug: string;
  sku: string;
  price: number;
  oldPrice?: number | null;
  discount?: number | null;
  stock: number;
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

export interface UpdateProductData {
  stores?: StoreSlug[];
  categoryId?: string;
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
}

export interface LowStockItem {
  productId: string;
  productName: string;
  store: StoreSlug | null;
  sku: string;
  productStock: number;
  variantId: string | null;
  variantSku: string | null;
  size: string | null;
  color: string | null;
  stock: number;
}

export interface IProductRepository {
  findAdminMany(
    filter: AdminProductFilter,
  ): Promise<PaginatedResult<ProductEntity>>;
  findStorefrontMany(
    filter: StorefrontProductFilter,
  ): Promise<PaginatedResult<ProductEntity>>;
  findBestsellers(
    limit: number,
    store?: StoreSlug,
  ): Promise<ProductEntity[]>;
  /** Products shown on `store` priced below their old price, biggest saving first. */
  findDiscounted(store: StoreSlug, limit: number): Promise<ProductEntity[]>;
  /** For each ceiling, how many products shown on `store` cost at most that much. */
  countAtOrBelowPrices(store: StoreSlug, ceilings: number[]): Promise<Map<number, number>>;
  findById(
    id: string,
    tx?: PrismaTransactionClient,
  ): Promise<ProductEntity | null>;
  findActiveByIdOrSlug(
    idOrSlug: string,
    store?: StoreSlug,
  ): Promise<ProductEntity | null>;
  findBySlug(slug: string): Promise<ProductEntity | null>;
  findBySku(sku: string): Promise<ProductEntity | null>;
  findByIds(ids: string[]): Promise<ProductEntity[]>;
  create(
    data: CreateProductData,
    tx?: PrismaTransactionClient,
  ): Promise<ProductEntity>;
  update(
    id: string,
    data: UpdateProductData,
    tx?: PrismaTransactionClient,
  ): Promise<ProductEntity>;
  replaceVariants(
    productId: string,
    variants: ProductVariantInput[],
    tx?: PrismaTransactionClient,
  ): Promise<ProductVariantEntity[]>;
  updateVariantStock(
    variantId: string,
    stock: number,
    tx?: PrismaTransactionClient,
  ): Promise<ProductVariantEntity>;
  /**
   * True when the product can be sold on `store`: published, assigned to the
   * store, and its category is active, visible and assigned to the store too.
   */
  /**
   * Side effects of taking a product off storefronts: deactivates its limited
   * deals there and removes it from those storefronts' flash sales. The
   * product row itself is untouched.
   */
  /** Replaces the product's per-storefront categories with exactly these. */
  setPlacements(
    productId: string,
    placements: ProductPlacementInput[],
    tx?: PrismaTransactionClient,
  ): Promise<void>;

  detachFromStorefronts(
    productId: string,
    stores: StoreSlug[],
    tx: PrismaTransactionClient,
  ): Promise<void>;
  isPurchasableInStore(
    productId: string,
    store: StoreSlug,
    tx?: PrismaTransactionClient,
  ): Promise<boolean>;
  sumVariantStock(
    productId: string,
    tx?: PrismaTransactionClient,
  ): Promise<{ hasVariants: boolean; totalStock: number }>;
  updateStatusAndFeatured(
    id: string,
    data: { status?: ProductStatus; isFeatured?: boolean },
  ): Promise<ProductEntity>;
  findLowStock(
    threshold: number,
    store?: StoreSlug,
  ): Promise<LowStockItem[]>;
  delete(id: string): Promise<void>;
}

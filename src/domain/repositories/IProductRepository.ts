import type { PrismaTransactionClient } from '../../utils/transaction';
import type {
  PaginatedResult,
  ProductEntity,
  ProductSort,
  ProductStatus,
  ProductVariantEntity,
  StoreSlug,
} from '../types/catalog';

export interface AdminProductFilter {
  store?: StoreSlug;
  categoryId?: string;
  subcategory?: string;
  status?: ProductStatus;
  isFeatured?: boolean;
  isBestseller?: boolean;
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
  store: StoreSlug;
  categoryId: string;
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
  tag?: string | null;
  image: string;
  gallery?: string[];
  description?: string | null;
  specs?: Record<string, string> | null;
  sizes?: string[];
  colors?: string[];
  variants?: ProductVariantInput[];
}

export interface UpdateProductData {
  store?: StoreSlug;
  categoryId?: string;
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
  tag?: string | null;
  image?: string;
  gallery?: string[];
  description?: string | null;
  specs?: Record<string, string> | null;
  sizes?: string[];
  colors?: string[];
}

export interface LowStockItem {
  productId: string;
  productName: string;
  store: StoreSlug;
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
  findById(
    id: string,
    tx?: PrismaTransactionClient,
  ): Promise<ProductEntity | null>;
  findActiveByIdOrSlug(
    idOrSlug: string,
    store?: StoreSlug,
  ): Promise<ProductEntity | null>;
  findByStoreAndSlug(
    store: StoreSlug,
    slug: string,
  ): Promise<ProductEntity | null>;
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
  decrementProductStock(
    productId: string,
    qty: number,
    tx: PrismaTransactionClient,
  ): Promise<boolean>;
  decrementVariantStock(
    variantId: string,
    qty: number,
    tx: PrismaTransactionClient,
  ): Promise<boolean>;
  incrementProductStock(
    productId: string,
    qty: number,
    tx: PrismaTransactionClient,
  ): Promise<void>;
  incrementVariantStock(
    variantId: string,
    qty: number,
    tx: PrismaTransactionClient,
  ): Promise<void>;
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

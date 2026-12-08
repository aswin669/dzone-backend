import type {
  LowStockItem,
  ProductVariantInput,
} from '../repositories/IProductRepository';
import type {
  PaginatedResult,
  ProductEntity,
  ProductStatus,
  StoreSlug,
} from '../types/catalog';

export interface AdminProductListInput {
  store?: StoreSlug;
  categoryId?: string;
  subcategory?: string;
  status?: ProductStatus;
  isFeatured?: boolean;
  isBestseller?: boolean;
  lowStock?: boolean;
  lowStockThreshold?: number;
  search?: string;
  page?: number;
  limit?: number;
}

export interface CreateProductInput {
  store: StoreSlug;
  categoryId: string;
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
  tag?: string | null;
  image: string;
  gallery?: string[];
  description?: string | null;
  specs?: Record<string, string> | null;
  sizes?: string[];
  colors?: string[];
  variants?: ProductVariantInput[];
}

export interface UpdateProductInput {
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
  variants?: ProductVariantInput[];
}

export interface UpdateProductStatusInput {
  status?: ProductStatus;
  isFeatured?: boolean;
}

export interface QuickStockUpdateInput {
  variantId?: string;
  stock: number;
}

export interface IAdminProductService {
  list(input: AdminProductListInput): Promise<PaginatedResult<ProductEntity>>;
  getById(id: string): Promise<ProductEntity>;
  create(input: CreateProductInput): Promise<ProductEntity>;
  update(id: string, input: UpdateProductInput): Promise<ProductEntity>;
  updateStatus(
    id: string,
    input: UpdateProductStatusInput,
  ): Promise<ProductEntity>;
  updateStock(
    id: string,
    input: QuickStockUpdateInput,
  ): Promise<ProductEntity>;
  getLowStock(threshold: number, store?: StoreSlug): Promise<LowStockItem[]>;
  delete(id: string): Promise<void>;
}

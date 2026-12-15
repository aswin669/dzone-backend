export type StoreSlug = 'd-zone' | 'dream-moto' | 'dream-decore';

export type CategoryStatus = 'Active' | 'Inactive';

export type ProductStatus = 'Active' | 'Draft' | 'Archived';

export type UserRole = 'ADMIN' | 'USER';

export type ProductSort = 'price_asc' | 'price_desc' | 'rating' | 'newest';

export interface ProductDimensions {
  length?: number | null;
  width?: number | null;
  height?: number | null;
  unit?: string | null;
}

export interface CategoryEntity {
  id: string;
  store: StoreSlug | null;
  stores: StoreSlug[];
  name: string;
  slug: string;
  icon: string | null;
  image: string | null;
  bannerImage: string | null;
  description: string | null;
  subcategories: string[];
  status: CategoryStatus;
  isVisible: boolean;
  sortOrder: number;
  productCount?: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProductVariantEntity {
  id: string;
  productId: string;
  size: string | null;
  color: string | null;
  sku: string | null;
  price: number | null;
  stock: number;
}

export interface ProductEntity {
  id: string;
  store: StoreSlug | null;
  stores: StoreSlug[];
  categoryId: string;
  category?: {
    id: string;
    name: string;
    slug: string;
  };
  subcategory: string | null;
  name: string;
  slug: string;
  sku: string;
  price: number;
  oldPrice: number | null;
  discount: number | null;
  stock: number;
  status: ProductStatus;
  isFeatured: boolean;
  isBestseller: boolean;
  isNewArrival: boolean;
  tag: string | null;
  image: string;
  gallery: string[];
  description: string | null;
  specs: Record<string, string> | null;
  sizes: string[];
  colors: string[];
  weight: string | null;
  dimensions: ProductDimensions | null;
  seoTitle: string | null;
  seoDescription: string | null;
  rating: number;
  ratingCount: number;
  variants?: ProductVariantEntity[];
  createdAt: Date;
  updatedAt: Date;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaginatedResult<T> {
  items: T[];
  meta: PaginationMeta;
}

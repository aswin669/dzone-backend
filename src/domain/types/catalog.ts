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
  status: CategoryStatus;
  isVisible: boolean;
  sortOrder: number;
  seoTitle: string | null;
  seoDescription: string | null;
  productCount?: number;
  createdAt: Date;
  updatedAt: Date;
}

/** What removing a storefront from a category would hide. */
export interface CategoryStoreImpact {
  categoryId: string;
  store: StoreSlug;
  productsAffected: number;
  publishedProductsAffected: number;
  /** Published products that are on no other storefront and would vanish entirely. */
  publishedOnlyOnThisStore: number;
  sample: Array<{ id: string; name: string; sku: string }>;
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

/** Where a product is filed on one storefront. */
export interface ProductPlacementEntity {
  store: StoreSlug;
  categoryId: string;
  category?: { id: string; name: string; slug: string };
}

/** Category to use on one storefront. */
export interface ProductPlacementInput {
  store: StoreSlug;
  categoryId: string;
}

export interface ProductEntity {
  id: string;
  store: StoreSlug | null;
  stores: StoreSlug[];
  /**
   * Main category. On storefront responses for one store, categoryId
   * and category are that store's placement.
   */
  categoryId: string;
  category?: {
    id: string;
    name: string;
    slug: string;
  };
  /** One entry per storefront the product is on. */
  placements: ProductPlacementEntity[];
  name: string;
  slug: string;
  sku: string;
  price: number;
  oldPrice: number | null;
  discount: number | null;
  /** Storefront responses only: on sale until then (see utils/salePricing). */
  saleEndsAt?: Date;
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
  /** Packed weight in grams, for courier booking. */
  shippingWeightGrams: number | null;
  packageLengthCm: number | null;
  packageWidthCm: number | null;
  packageHeightCm: number | null;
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

import type {
  CategoryEntity,
  CategoryStatus,
  CategoryStoreImpact,
  StoreSlug,
} from '../types/catalog';

export interface AdminCategoryListInput {
  store?: StoreSlug;
  status?: CategoryStatus;
  search?: string;
}

export interface CreateCategoryInput {
  store?: StoreSlug;
  stores?: StoreSlug[];
  name: string;
  slug: string;
  icon?: string | null;
  image?: string | null;
  bannerImage?: string | null;
  description?: string | null;
  status?: CategoryStatus;
  isVisible?: boolean;
  sortOrder?: number;
  seoTitle?: string | null;
  seoDescription?: string | null;
}

export interface UpdateCategoryInput {
  store?: StoreSlug;
  stores?: StoreSlug[];
  name?: string;
  slug?: string;
  icon?: string | null;
  image?: string | null;
  bannerImage?: string | null;
  description?: string | null;
  status?: CategoryStatus;
  isVisible?: boolean;
  sortOrder?: number;
  seoTitle?: string | null;
  seoDescription?: string | null;
  /** Required to remove a storefront that still has products in this category. */
  confirmStoreRemoval?: boolean;
}

export interface IAdminCategoryService {
  /** All categories matching the filter. */
  list(input: AdminCategoryListInput): Promise<CategoryEntity[]>;
  getById(id: string): Promise<CategoryEntity>;
  create(input: CreateCategoryInput): Promise<CategoryEntity>;
  update(id: string, input: UpdateCategoryInput): Promise<CategoryEntity>;
  updateStatus(id: string, status: CategoryStatus): Promise<CategoryEntity>;
  delete(id: string): Promise<void>;
  getStoreImpact(id: string, store: StoreSlug): Promise<CategoryStoreImpact>;
}

import type {
  CategoryEntity,
  CategoryStatus,
  StoreSlug,
} from '../types/catalog';

export interface CategoryFilter {
  store?: StoreSlug;
  status?: CategoryStatus;
  onlyVisible?: boolean;
  search?: string;
  onlyActiveProductsCount?: boolean;
}

export interface CreateCategoryData {
  stores: StoreSlug[];
  name: string;
  slug: string;
  icon?: string | null;
  image?: string | null;
  bannerImage?: string | null;
  description?: string | null;
  subcategories?: string[];
  status?: CategoryStatus;
  isVisible?: boolean;
  sortOrder?: number;
}

export interface UpdateCategoryData {
  stores?: StoreSlug[];
  name?: string;
  slug?: string;
  icon?: string | null;
  image?: string | null;
  bannerImage?: string | null;
  description?: string | null;
  subcategories?: string[];
  status?: CategoryStatus;
  isVisible?: boolean;
  sortOrder?: number;
}

export interface ICategoryRepository {
  findMany(filter: CategoryFilter): Promise<CategoryEntity[]>;
  findById(id: string): Promise<CategoryEntity | null>;
  findBySlug(slug: string): Promise<CategoryEntity | null>;
  findActiveBySlug(
    slug: string,
    store?: StoreSlug,
  ): Promise<CategoryEntity | null>;
  countProducts(categoryId: string): Promise<number>;
  create(data: CreateCategoryData): Promise<CategoryEntity>;
  update(id: string, data: UpdateCategoryData): Promise<CategoryEntity>;
  updateStatus(id: string, status: CategoryStatus): Promise<CategoryEntity>;
  delete(id: string): Promise<void>;
}

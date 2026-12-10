import type {
  CategoryEntity,
  CategoryStatus,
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
  subcategories?: string[];
  status?: CategoryStatus;
  isVisible?: boolean;
  sortOrder?: number;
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
  subcategories?: string[];
  status?: CategoryStatus;
  isVisible?: boolean;
  sortOrder?: number;
}

export interface IAdminCategoryService {
  list(input: AdminCategoryListInput): Promise<CategoryEntity[]>;
  getById(id: string): Promise<CategoryEntity>;
  create(input: CreateCategoryInput): Promise<CategoryEntity>;
  update(id: string, input: UpdateCategoryInput): Promise<CategoryEntity>;
  updateStatus(id: string, status: CategoryStatus): Promise<CategoryEntity>;
  delete(id: string): Promise<void>;
}

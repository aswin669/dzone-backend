import type { PrismaTransactionClient } from '../../utils/transaction';
import type {
  CategoryEntity,
  CategoryStatus,
  CategoryStoreImpact,
  StoreSlug,
} from '../types/catalog';

export interface CategoryFilter {
  store?: StoreSlug;
  status?: CategoryStatus;
  /** Storefront view: hides invisible categories. */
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
  status?: CategoryStatus;
  isVisible?: boolean;
  sortOrder?: number;
  seoTitle?: string | null;
  seoDescription?: string | null;
}

export interface UpdateCategoryData {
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
}

export interface ICategoryRepository {
  /** All categories matching the filter. */
  findMany(filter: CategoryFilter): Promise<CategoryEntity[]>;
  /** One category by id. */
  findById(
    id: string,
    tx?: PrismaTransactionClient,
  ): Promise<CategoryEntity | null>;
  findBySlug(
    slug: string,
    tx?: PrismaTransactionClient,
  ): Promise<CategoryEntity | null>;
  findActiveBySlug(
    slug: string,
    store?: StoreSlug,
  ): Promise<CategoryEntity | null>;
  /** Products filed under this category. */
  countProducts(
    categoryId: string,
    tx?: PrismaTransactionClient,
  ): Promise<number>;
  create(
    data: CreateCategoryData,
    tx?: PrismaTransactionClient,
  ): Promise<CategoryEntity>;
  update(
    id: string,
    data: UpdateCategoryData,
    tx?: PrismaTransactionClient,
  ): Promise<CategoryEntity>;
  updateStatus(id: string, status: CategoryStatus): Promise<CategoryEntity>;
  delete(id: string, tx?: PrismaTransactionClient): Promise<void>;
  getStoreImpact(
    categoryId: string,
    store: StoreSlug,
  ): Promise<CategoryStoreImpact>;
}

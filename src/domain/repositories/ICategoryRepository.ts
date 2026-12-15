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
  /** Storefront view: hides invisible categories and inactive/invisible children. */
  onlyVisible?: boolean;
  search?: string;
  onlyActiveProductsCount?: boolean;
}

export interface CreateCategoryData {
  stores: StoreSlug[];
  parentId?: string | null;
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
  /** Top-level categories, each with its `children` (subcategories). */
  findMany(filter: CategoryFilter): Promise<CategoryEntity[]>;
  /** Any category or subcategory, with `children` loaded. */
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
  findChildByName(
    parentId: string,
    name: string,
    tx?: PrismaTransactionClient,
  ): Promise<CategoryEntity | null>;
  /** Products that use this row as their category or as their subcategory. */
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
  /** Subcategories always carry their parent's storefronts. */
  setChildrenStores(
    parentId: string,
    stores: StoreSlug[],
    tx?: PrismaTransactionClient,
  ): Promise<void>;
  /** Rewrites the deprecated `subcategories` names array from the children. */
  syncLegacySubcategoryNames(
    parentId: string,
    tx?: PrismaTransactionClient,
  ): Promise<void>;
  /** Keeps the denormalized Product.subcategory text in step with a rename. */
  syncProductSubcategoryName(
    subcategoryId: string,
    name: string,
    tx?: PrismaTransactionClient,
  ): Promise<void>;
  getStoreImpact(
    categoryId: string,
    store: StoreSlug,
  ): Promise<CategoryStoreImpact>;
}

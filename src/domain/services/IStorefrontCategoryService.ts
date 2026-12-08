import type { CategoryEntity, StoreSlug } from '../types/catalog';

export interface IStorefrontCategoryService {
  listActive(store?: StoreSlug): Promise<CategoryEntity[]>;
  getActiveBySlug(slug: string, store?: StoreSlug): Promise<CategoryEntity>;
}

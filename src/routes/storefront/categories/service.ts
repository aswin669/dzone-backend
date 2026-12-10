import type { ICategoryRepository } from '../../../domain/repositories/ICategoryRepository';
import type { IStorefrontCategoryService } from '../../../domain/services/IStorefrontCategoryService';
import type { CategoryEntity, StoreSlug } from '../../../domain/types/catalog';
import { NotFoundError } from '../../../utils/errors';

export class StorefrontCategoryService implements IStorefrontCategoryService {
  constructor(private readonly categoryRepo: ICategoryRepository) {}

  async listActive(
    store?: StoreSlug,
    search?: string,
  ): Promise<CategoryEntity[]> {
    return this.categoryRepo.findMany({
      store,
      status: 'Active',
      onlyVisible: true,
      search,
      onlyActiveProductsCount: true,
    });
  }

  async getActiveBySlug(
    slug: string,
    store?: StoreSlug,
  ): Promise<CategoryEntity> {
    const category = await this.categoryRepo.findActiveBySlug(slug, store);
    if (!category) {
      throw new NotFoundError('Category not found');
    }
    return category;
  }
}

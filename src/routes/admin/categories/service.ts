import type { ICategoryRepository } from '../../../domain/repositories/ICategoryRepository';
import type {
  AdminCategoryListInput,
  CreateCategoryInput,
  IAdminCategoryService,
  UpdateCategoryInput,
} from '../../../domain/services/IAdminCategoryService';
import type {
  CategoryEntity,
  CategoryStatus,
  StoreSlug,
} from '../../../domain/types/catalog';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from '../../../utils/errors';

function resolveStores(
  stores?: StoreSlug[],
  store?: StoreSlug,
): StoreSlug[] | undefined {
  if (stores && stores.length > 0) {
    return Array.from(new Set(stores));
  }
  if (store) {
    return [store];
  }
  return undefined;
}

export class AdminCategoryService implements IAdminCategoryService {
  constructor(private readonly categoryRepo: ICategoryRepository) {}

  async list(input: AdminCategoryListInput): Promise<CategoryEntity[]> {
    return this.categoryRepo.findMany({
      store: input.store,
      status: input.status,
      search: input.search,
    });
  }

  async getById(id: string): Promise<CategoryEntity> {
    const category = await this.categoryRepo.findById(id);
    if (!category) {
      throw new NotFoundError('Category not found');
    }
    return category;
  }

  async create(input: CreateCategoryInput): Promise<CategoryEntity> {
    const stores = resolveStores(input.stores, input.store);
    if (!stores || stores.length === 0) {
      throw new BadRequestError('At least one storefront must be selected');
    }

    const existing = await this.categoryRepo.findBySlug(input.slug);
    if (existing) {
      throw new ConflictError(`Category slug "${input.slug}" already exists`);
    }

    return this.categoryRepo.create({
      stores,
      name: input.name,
      slug: input.slug,
      icon: input.icon,
      image: input.image,
      bannerImage: input.bannerImage,
      description: input.description,
      subcategories: input.subcategories,
      status: input.status,
      isVisible: input.isVisible,
      sortOrder: input.sortOrder,
    });
  }

  async update(
    id: string,
    input: UpdateCategoryInput,
  ): Promise<CategoryEntity> {
    const existing = await this.categoryRepo.findById(id);
    if (!existing) {
      throw new NotFoundError('Category not found');
    }

    if (input.slug && input.slug !== existing.slug) {
      const duplicate = await this.categoryRepo.findBySlug(input.slug);
      if (duplicate && duplicate.id !== id) {
        throw new ConflictError(`Category slug "${input.slug}" already exists`);
      }
    }

    const resolvedStores = resolveStores(input.stores, input.store);
    return this.categoryRepo.update(id, {
      ...(resolvedStores !== undefined ? { stores: resolvedStores } : {}),
      name: input.name,
      slug: input.slug,
      icon: input.icon,
      image: input.image,
      bannerImage: input.bannerImage,
      description: input.description,
      subcategories: input.subcategories,
      status: input.status,
      isVisible: input.isVisible,
      sortOrder: input.sortOrder,
    });
  }

  async updateStatus(
    id: string,
    status: CategoryStatus,
  ): Promise<CategoryEntity> {
    const existing = await this.categoryRepo.findById(id);
    if (!existing) {
      throw new NotFoundError('Category not found');
    }

    return this.categoryRepo.updateStatus(id, status);
  }

  async delete(id: string): Promise<void> {
    const existing = await this.categoryRepo.findById(id);
    if (!existing) {
      throw new NotFoundError('Category not found');
    }

    const linkedProducts = await this.categoryRepo.countProducts(id);
    if (linkedProducts > 0) {
      throw new ConflictError(
        `Cannot delete category with ${linkedProducts} linked product(s). Reassign or delete those products first.`,
      );
    }

    await this.categoryRepo.delete(id);
  }
}

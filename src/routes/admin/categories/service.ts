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
} from '../../../domain/types/catalog';
import { ConflictError, NotFoundError } from '../../../utils/errors';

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
    const existing = await this.categoryRepo.findByStoreAndSlug(
      input.store,
      input.slug,
    );
    if (existing) {
      throw new ConflictError(
        `Category slug "${input.slug}" already exists in store "${input.store}"`,
      );
    }

    return this.categoryRepo.create(input);
  }

  async update(
    id: string,
    input: UpdateCategoryInput,
  ): Promise<CategoryEntity> {
    const existing = await this.categoryRepo.findById(id);
    if (!existing) {
      throw new NotFoundError('Category not found');
    }

    const targetStore = input.store ?? existing.store;
    const targetSlug = input.slug ?? existing.slug;
    if (targetStore !== existing.store || targetSlug !== existing.slug) {
      const duplicate = await this.categoryRepo.findByStoreAndSlug(
        targetStore,
        targetSlug,
      );
      if (duplicate && duplicate.id !== id) {
        throw new ConflictError(
          `Category slug "${targetSlug}" already exists in store "${targetStore}"`,
        );
      }
    }

    return this.categoryRepo.update(id, input);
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

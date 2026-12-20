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
  CategoryStoreImpact,
  StoreSlug,
} from '../../../domain/types/catalog';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from '../../../utils/errors';
import {
  type PrismaTransactionClient,
  runTransaction,
} from '../../../utils/transaction';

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

    return runTransaction(async (tx) => {
      const created = await this.categoryRepo.create(
        {
          stores,
          name: input.name,
          slug: input.slug,
          icon: input.icon,
          image: input.image,
          bannerImage: input.bannerImage,
          description: input.description,
          status: input.status,
          isVisible: input.isVisible,
          sortOrder: input.sortOrder,
          seoTitle: input.seoTitle,
          seoDescription: input.seoDescription,
        },
        tx,
      );

      return this.mustFind(created.id, tx);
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

    if (resolvedStores !== undefined) {
      await this.assertStoreRemovalConfirmed(
        existing,
        resolvedStores,
        input.confirmStoreRemoval === true,
      );
    }

    return runTransaction(async (tx) => {
      await this.categoryRepo.update(
        id,
        {
          ...(resolvedStores !== undefined ? { stores: resolvedStores } : {}),
          name: input.name,
          slug: input.slug,
          icon: input.icon,
          image: input.image,
          bannerImage: input.bannerImage,
          description: input.description,
          status: input.status,
          isVisible: input.isVisible,
          sortOrder: input.sortOrder,
          seoTitle: input.seoTitle,
          seoDescription: input.seoDescription,
        },
        tx,
      );

      return this.mustFind(id, tx);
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

  async getStoreImpact(
    id: string,
    store: StoreSlug,
  ): Promise<CategoryStoreImpact> {
    const existing = await this.categoryRepo.findById(id);
    if (!existing) {
      throw new NotFoundError('Category not found');
    }
    return this.categoryRepo.getStoreImpact(id, store);
  }

  /**
   * Removing a storefront from a category hides its products there. Require an
   * explicit confirmation when that would affect any product, and report what.
   */
  private async assertStoreRemovalConfirmed(
    existing: CategoryEntity,
    nextStores: StoreSlug[],
    confirmed: boolean,
  ): Promise<void> {
    if (confirmed) return;
    const removed = existing.stores.filter((s) => !nextStores.includes(s));
    const impacts: CategoryStoreImpact[] = [];
    for (const store of removed) {
      const impact = await this.categoryRepo.getStoreImpact(existing.id, store);
      if (impact.productsAffected > 0) impacts.push(impact);
    }
    if (impacts.length > 0) {
      const summary = impacts
        .map((i) => `${i.productsAffected} product(s) on ${i.store}`)
        .join(', ');
      throw new ConflictError(
        `Removing this storefront hides ${summary}. Products are not deleted. Resend with confirmStoreRemoval: true to proceed.`,
        { impacts },
      );
    }
  }

  private async mustFind(
    id: string,
    tx?: PrismaTransactionClient,
  ): Promise<CategoryEntity> {
    const found = await this.categoryRepo.findById(id, tx);
    if (!found) throw new NotFoundError('Category not found');
    return found;
  }
}

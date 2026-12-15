import type { ICategoryRepository } from '../../../domain/repositories/ICategoryRepository';
import type {
  AdminCategoryListInput,
  CreateCategoryInput,
  CreateSubcategoryInput,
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

export function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'sub'
  );
}

/** Trims and removes case-insensitive duplicates, keeping first occurrence order. */
function normalizeNames(names: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of names) {
    const name = raw.trim();
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    result.push(name);
  }
  return result;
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

      if (input.subcategories && input.subcategories.length > 0) {
        await this.replaceChildrenByNames(created, input.subcategories, tx);
      }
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

    if (existing.parentId) {
      return this.updateSubcategory(existing, input, resolvedStores);
    }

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

      if (resolvedStores !== undefined) {
        await this.categoryRepo.setChildrenStores(id, resolvedStores, tx);
      }
      if (input.subcategories !== undefined) {
        await this.replaceChildrenByNames(existing, input.subcategories, tx);
      }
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

    // For a top-level category this also covers products in its
    // subcategories, because those products carry the parent's categoryId.
    const linkedProducts = await this.categoryRepo.countProducts(id);
    if (linkedProducts > 0) {
      throw new ConflictError(
        `Cannot delete category with ${linkedProducts} linked product(s). Reassign or delete those products first.`,
      );
    }

    await runTransaction(async (tx) => {
      for (const child of existing.children ?? []) {
        await this.categoryRepo.delete(child.id, tx);
      }
      await this.categoryRepo.delete(id, tx);
      if (existing.parentId) {
        await this.categoryRepo.syncLegacySubcategoryNames(
          existing.parentId,
          tx,
        );
      }
    });
  }

  async createSubcategory(
    parentId: string,
    input: CreateSubcategoryInput,
  ): Promise<CategoryEntity> {
    const parent = await this.categoryRepo.findById(parentId);
    if (!parent) {
      throw new NotFoundError('Category not found');
    }
    if (parent.parentId) {
      throw new BadRequestError('Subcategories cannot have subcategories');
    }

    const name = input.name.trim();
    const duplicate = await this.categoryRepo.findChildByName(parentId, name);
    if (duplicate) {
      throw new ConflictError(
        `"${parent.name}" already has a subcategory named "${duplicate.name}"`,
      );
    }

    if (input.slug) {
      const taken = await this.categoryRepo.findBySlug(input.slug);
      if (taken) {
        throw new ConflictError(`Category slug "${input.slug}" already exists`);
      }
    }

    return runTransaction(async (tx) => {
      const child = await this.categoryRepo.create(
        {
          stores: parent.stores,
          parentId,
          name,
          slug: input.slug ?? (await this.uniqueChildSlug(parent, name, tx)),
          icon: input.icon,
          image: input.image,
          bannerImage: input.bannerImage,
          description: input.description,
          status: input.status,
          isVisible: input.isVisible,
          sortOrder: input.sortOrder ?? (parent.children?.length ?? 0),
          seoTitle: input.seoTitle,
          seoDescription: input.seoDescription,
        },
        tx,
      );
      await this.categoryRepo.syncLegacySubcategoryNames(parentId, tx);
      return child;
    });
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

  private async updateSubcategory(
    existing: CategoryEntity,
    input: UpdateCategoryInput,
    resolvedStores: StoreSlug[] | undefined,
  ): Promise<CategoryEntity> {
    const parentId = existing.parentId!;

    if (resolvedStores !== undefined) {
      throw new BadRequestError(
        'Subcategories inherit storefronts from their parent category',
      );
    }
    if (input.subcategories !== undefined) {
      throw new BadRequestError('Subcategories cannot have subcategories');
    }

    const nextName = input.name?.trim();
    if (nextName && nextName.toLowerCase() !== existing.name.toLowerCase()) {
      const duplicate = await this.categoryRepo.findChildByName(
        parentId,
        nextName,
      );
      if (duplicate && duplicate.id !== existing.id) {
        throw new ConflictError(
          `This category already has a subcategory named "${duplicate.name}"`,
        );
      }
    }

    return runTransaction(async (tx) => {
      const updated = await this.categoryRepo.update(
        existing.id,
        {
          name: nextName,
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
      if (nextName && nextName !== existing.name) {
        await this.categoryRepo.syncProductSubcategoryName(
          existing.id,
          nextName,
          tx,
        );
      }
      await this.categoryRepo.syncLegacySubcategoryNames(parentId, tx);
      return updated;
    });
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

  /** Applies a legacy full list of subcategory names to the category's children. */
  private async replaceChildrenByNames(
    parent: CategoryEntity,
    rawNames: string[],
    tx: PrismaTransactionClient,
  ): Promise<void> {
    const names = normalizeNames(rawNames);
    const current = (await this.mustFind(parent.id, tx)).children ?? [];
    const byKey = new Map(current.map((c) => [c.name.toLowerCase(), c]));
    const wanted = new Set(names.map((n) => n.toLowerCase()));

    for (const child of current) {
      if (wanted.has(child.name.toLowerCase())) continue;
      const used = await this.categoryRepo.countProducts(child.id, tx);
      if (used > 0) {
        throw new ConflictError(
          `Subcategory "${child.name}" is used by ${used} product(s). Move those products before removing it.`,
        );
      }
      await this.categoryRepo.delete(child.id, tx);
    }

    for (const [index, name] of names.entries()) {
      const match = byKey.get(name.toLowerCase());
      if (match) {
        if (match.sortOrder !== index) {
          await this.categoryRepo.update(match.id, { sortOrder: index }, tx);
        }
        continue;
      }
      await this.categoryRepo.create(
        {
          stores: parent.stores,
          parentId: parent.id,
          name,
          slug: await this.uniqueChildSlug(parent, name, tx),
          sortOrder: index,
        },
        tx,
      );
    }

    await this.categoryRepo.syncLegacySubcategoryNames(parent.id, tx);
  }

  private async uniqueChildSlug(
    parent: CategoryEntity,
    name: string,
    tx?: PrismaTransactionClient,
  ): Promise<string> {
    const base = `${parent.slug}-${slugify(name)}`;
    let candidate = base;
    for (let n = 2; await this.categoryRepo.findBySlug(candidate, tx); n += 1) {
      candidate = `${base}-${n}`;
    }
    return candidate;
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

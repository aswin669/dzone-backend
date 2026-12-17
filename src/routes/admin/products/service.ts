import type { ICategoryRepository } from '../../../domain/repositories/ICategoryRepository';
import type {
  IProductRepository,
  LowStockItem,
} from '../../../domain/repositories/IProductRepository';
import type {
  AdminActor,
  AdminProductListInput,
  BulkStorefrontChangeResult,
  CreateProductInput,
  IAdminProductService,
  QuickStockUpdateInput,
  StorefrontChangeInput,
  UpdateProductInput,
  UpdateProductStatusInput,
} from '../../../domain/services/IAdminProductService';
import type { IInventoryService } from '../../../domain/services/IInventoryService';
import type {
  CategoryEntity,
  PaginatedResult,
  ProductEntity,
  ProductPlacementEntity,
  ProductPlacementInput,
  ProductStatus,
  StoreSlug,
} from '../../../domain/types/catalog';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from '../../../utils/errors';
import { computeDiscountPercent } from '../../../utils/store';
import { runTransaction } from '../../../utils/transaction';

const STORE_LABELS: Record<StoreSlug, string> = {
  'd-zone': 'D-Zone',
  'dream-moto': 'Dream Moto',
  'dream-decore': 'Decore Dreams',
};

const labelStores = (stores: StoreSlug[]) =>
  stores.map((s) => STORE_LABELS[s]).join(', ');

/**
 * `stores` wins when sent, even as an empty list (a Draft may have none);
 * the legacy single `store` is accepted for older clients.
 */
function resolveStores(
  stores?: StoreSlug[],
  store?: StoreSlug,
): StoreSlug[] | undefined {
  if (stores !== undefined) return Array.from(new Set(stores));
  if (store) return [store];
  return undefined;
}

function assertPublishable(status: ProductStatus, stores: StoreSlug[]): void {
  if (status === 'Active' && stores.length === 0) {
    throw new BadRequestError(
      'Select at least one storefront before publishing, or save the product as Draft',
    );
  }
}

/**
 * Placements after a storefront-only change: kept storefronts keep their
 * category; added ones use the main category (already checked to cover them).
 */
function placementsForStores(
  product: ProductEntity,
  next: StoreSlug[],
): ProductPlacementInput[] {
  return next.map((store) => {
    const kept = product.placements.find((p) => p.store === store);
    return kept
      ? { store, categoryId: kept.categoryId, subcategoryId: kept.subcategoryId }
      : { store, categoryId: product.categoryId, subcategoryId: product.subcategoryId };
  });
}

interface Placement {
  subcategoryId: string | null;
  subcategory: string | null;
}

interface StorefrontPlan {
  next: StoreSlug[];
  removed: StoreSlug[];
}

export class AdminProductService implements IAdminProductService {
  constructor(
    private readonly productRepo: IProductRepository,
    private readonly categoryRepo: ICategoryRepository,
    private readonly inventoryService: IInventoryService,
  ) {}

  async list(
    input: AdminProductListInput,
  ): Promise<PaginatedResult<ProductEntity>> {
    return this.productRepo.findAdminMany({
      store: input.store,
      categoryId: input.categoryId,
      subcategory: input.subcategory,
      subcategoryId: input.subcategoryId,
      stock: input.stock,
      status: input.status,
      isFeatured: input.isFeatured,
      isBestseller: input.isBestseller,
      isNewArrival: input.isNewArrival,
      lowStock: input.lowStock,
      lowStockThreshold: input.lowStockThreshold ?? 5,
      search: input.search,
      page: input.page ?? 1,
      limit: input.limit ?? 20,
    });
  }

  async getById(id: string): Promise<ProductEntity> {
    const product = await this.productRepo.findById(id);
    if (!product) {
      throw new NotFoundError('Product not found');
    }
    return product;
  }

  async create(
    input: CreateProductInput,
    actor?: AdminActor,
  ): Promise<ProductEntity> {
    const stores = resolveStores(input.stores, input.store) ?? [];
    assertPublishable(input.status ?? 'Active', stores);

    const category = await this.loadTopLevelCategory(input.categoryId);
    const placement = this.resolveSubcategory(category, input) ?? {
      subcategoryId: null,
      subcategory: null,
    };
    const placements = await this.resolvePlacements(
      stores,
      category,
      placement,
      input.placements,
    );

    const existingSlug = await this.productRepo.findBySlug(input.slug);
    if (existingSlug) {
      throw new ConflictError(`Product slug "${input.slug}" already exists`);
    }

    const existingSku = await this.productRepo.findBySku(input.sku);
    if (existingSku) {
      throw new ConflictError(`Product SKU "${input.sku}" already exists`);
    }

    const variants = input.variants ?? [];
    const totalStock =
      variants.length > 0
        ? variants.reduce((sum, v) => sum + v.stock, 0)
        : (input.stock ?? 0);

    const discount =
      input.discount !== undefined
        ? input.discount
        : computeDiscountPercent(input.price, input.oldPrice);

    const {
      store: _legacyStore,
      stores: _stores,
      subcategory: _subcategory,
      subcategoryId: _subcategoryId,
      placements: _placements,
      ...rest
    } = input;
    return runTransaction(async (tx) => {
      const inserted = await this.productRepo.create(
        {
          ...rest,
          ...placement,
          stores,
          stock: totalStock,
          discount,
          variants,
        },
        tx,
      );
      await this.productRepo.setPlacements(inserted.id, placements, tx);
      const created = (await this.productRepo.findById(inserted.id, tx)) ?? inserted;

      // Opening balance in the ledger, per variant where variants exist.
      const ctx = {
        reason: 'ADMIN_ADJUST' as const,
        adminUserId: actor?.adminUserId ?? null,
        note: 'Initial stock',
      };
      const createdVariants = created.variants ?? [];
      if (createdVariants.length > 0) {
        for (const v of createdVariants) {
          await this.inventoryService.recordExternalChange(
            { productId: created.id, variantId: v.id, before: 0, after: v.stock },
            ctx,
            tx,
          );
        }
      } else {
        await this.inventoryService.recordExternalChange(
          { productId: created.id, variantId: null, before: 0, after: created.stock },
          ctx,
          tx,
        );
      }
      return created;
    });
  }

  async update(
    id: string,
    input: UpdateProductInput,
    actor?: AdminActor,
  ): Promise<ProductEntity> {
    const existing = await this.productRepo.findById(id);
    if (!existing) {
      throw new NotFoundError('Product not found');
    }

    const resolvedStores = resolveStores(input.stores, input.store);
    const targetStores = resolvedStores ?? existing.stores;
    assertPublishable(input.status ?? existing.status, targetStores);

    const categoryChanged =
      input.categoryId !== undefined && input.categoryId !== existing.categoryId;
    let placement: Placement | undefined;
    let placements: ProductPlacementInput[] | undefined;
    const mainChanged =
      categoryChanged ||
      input.subcategoryId !== undefined ||
      input.subcategory !== undefined;
    if (
      input.categoryId !== undefined ||
      resolvedStores !== undefined ||
      input.subcategoryId !== undefined ||
      input.subcategory !== undefined ||
      input.placements !== undefined
    ) {
      const category = await this.loadTopLevelCategory(
        input.categoryId ?? existing.categoryId,
      );
      placement = this.resolveSubcategory(category, input);
      // Moving to another category without naming a subcategory: keep the
      // current one only if it also belongs to the new category.
      if (placement === undefined && categoryChanged) {
        const stillValid = category.children?.some(
          (c) => c.id === existing.subcategoryId,
        );
        if (!stillValid) placement = { subcategoryId: null, subcategory: null };
      }
      // Older clients that change the main category without sending
      // placements move the product on every storefront, as before.
      placements = await this.resolvePlacements(
        targetStores,
        category,
        placement ?? {
          subcategoryId: existing.subcategoryId,
          subcategory: existing.subcategory,
        },
        input.placements,
        input.placements !== undefined || !mainChanged ? existing.placements : undefined,
      );
    }

    if (input.slug && input.slug !== existing.slug) {
      const duplicateSlug = await this.productRepo.findBySlug(input.slug);
      if (duplicateSlug && duplicateSlug.id !== id) {
        throw new ConflictError(`Product slug "${input.slug}" already exists`);
      }
    }

    if (input.sku && input.sku !== existing.sku) {
      const duplicateSku = await this.productRepo.findBySku(input.sku);
      if (duplicateSku && duplicateSku.id !== id) {
        throw new ConflictError(`Product SKU "${input.sku}" already exists`);
      }
    }

    const nextPrice = input.price ?? existing.price;
    const nextOldPrice =
      input.oldPrice !== undefined ? input.oldPrice : existing.oldPrice;
    const computedDiscount =
      input.discount !== undefined
        ? input.discount
        : input.price !== undefined || input.oldPrice !== undefined
          ? computeDiscountPercent(nextPrice, nextOldPrice)
          : undefined;

    const removedStores = resolvedStores
      ? existing.stores.filter((s) => !resolvedStores.includes(s))
      : [];

    return runTransaction(async (tx) => {
      let computedStock = input.stock;
      if (input.variants !== undefined) {
        await this.productRepo.replaceVariants(id, input.variants, tx);
        if (input.variants.length > 0) {
          computedStock = input.variants.reduce((sum, v) => sum + v.stock, 0);
        }
      }

      const {
        variants: _variants,
        store: _legacyStore,
        stores: _stores,
        subcategory: _subcategory,
        subcategoryId: _subcategoryId,
        placements: _placements,
        ...productFields
      } = input;
      let updated = await this.productRepo.update(
        id,
        {
          ...productFields,
          ...(placement ?? {}),
          ...(resolvedStores !== undefined ? { stores: resolvedStores } : {}),
          ...(computedStock !== undefined ? { stock: computedStock } : {}),
          ...(computedDiscount !== undefined
            ? { discount: computedDiscount }
            : {}),
        },
        tx,
      );

      await this.productRepo.detachFromStorefronts(id, removedStores, tx);
      if (placements) {
        await this.productRepo.setPlacements(id, placements, tx);
        updated = (await this.productRepo.findById(id, tx)) ?? updated;
      }

      // Variants are replaced wholesale on edit, so record the change at
      // product level (total stock) rather than per variant.
      await this.inventoryService.recordExternalChange(
        {
          productId: id,
          variantId: null,
          before: existing.stock,
          after: updated.stock,
        },
        {
          reason: 'ADMIN_ADJUST',
          adminUserId: actor?.adminUserId ?? null,
          note: 'Product edited',
        },
        tx,
      );
      return updated;
    });
  }

  async updateStatus(
    id: string,
    input: UpdateProductStatusInput,
  ): Promise<ProductEntity> {
    const existing = await this.productRepo.findById(id);
    if (!existing) {
      throw new NotFoundError('Product not found');
    }

    if (input.status !== undefined) {
      assertPublishable(input.status, existing.stores);
    }

    return this.productRepo.updateStatusAndFeatured(id, input);
  }

  async updateStorefronts(
    id: string,
    change: StorefrontChangeInput,
  ): Promise<ProductEntity> {
    const product = await this.productRepo.findById(id);
    if (!product) {
      throw new NotFoundError('Product not found');
    }

    const plan = this.planStorefrontChange(
      product,
      await this.loadTopLevelCategory(product.categoryId),
      change,
    );
    if (typeof plan === 'string') {
      throw new BadRequestError(plan);
    }

    return runTransaction(async (tx) => {
      await this.productRepo.update(id, { stores: plan.next }, tx);
      await this.productRepo.detachFromStorefronts(id, plan.removed, tx);
      await this.productRepo.setPlacements(id, placementsForStores(product, plan.next), tx);
      return (await this.productRepo.findById(id, tx))!;
    });
  }

  async bulkUpdateStorefronts(
    productIds: string[],
    change: StorefrontChangeInput,
  ): Promise<BulkStorefrontChangeResult> {
    const ids = Array.from(new Set(productIds));
    const products = await this.productRepo.findByIds(ids);
    const found = new Map(products.map((p) => [p.id, p]));

    const categories = new Map<string, CategoryEntity>();
    const plans = new Map<string, StorefrontPlan>();
    const errors: Array<{ productId: string; name?: string; reason: string }> =
      [];

    for (const id of ids) {
      const product = found.get(id);
      if (!product) {
        errors.push({ productId: id, reason: 'Product not found' });
        continue;
      }
      let category = categories.get(product.categoryId);
      if (!category) {
        category = await this.loadTopLevelCategory(product.categoryId);
        categories.set(product.categoryId, category);
      }
      const plan = this.planStorefrontChange(product, category, change);
      if (typeof plan === 'string') {
        errors.push({ productId: id, name: product.name, reason: plan });
      } else {
        plans.set(id, plan);
      }
    }

    if (errors.length > 0) {
      throw new BadRequestError(
        `No products were changed: ${errors.length} of ${ids.length} cannot be updated`,
        { errors },
      );
    }

    const updated = await runTransaction(async (tx) => {
      const results: ProductEntity[] = [];
      for (const [id, plan] of plans) {
        await this.productRepo.update(id, { stores: plan.next }, tx);
        await this.productRepo.detachFromStorefronts(id, plan.removed, tx);
        await this.productRepo.setPlacements(id, placementsForStores(found.get(id)!, plan.next), tx);
        results.push((await this.productRepo.findById(id, tx))!);
      }
      return results;
    });
    return { updated };
  }

  async updateStock(
    id: string,
    input: QuickStockUpdateInput,
    actor?: AdminActor,
  ): Promise<ProductEntity> {
    return runTransaction(async (tx) => {
      const existing = await this.productRepo.findById(id, tx);
      if (!existing) {
        throw new NotFoundError('Product not found');
      }

      const hasVariants = (existing.variants ?? []).length > 0;
      if (input.variantId) {
        const ownsVariant = existing.variants?.some(
          (v) => v.id === input.variantId,
        );
        if (!ownsVariant) {
          throw new NotFoundError('Variant not found for this product');
        }
      } else if (hasVariants) {
        // Product.stock is derived from variants; setting it directly would
        // break the invariant and be overwritten on the next variant change.
        throw new BadRequestError(
          'This product has variants; update stock on a specific variant',
        );
      }

      await this.inventoryService.setStock(
        {
          productId: id,
          variantId: input.variantId ?? null,
          stock: input.stock,
        },
        {
          reason: 'ADMIN_ADJUST',
          adminUserId: actor?.adminUserId ?? null,
          note: 'Quick stock update',
        },
        tx,
      );

      const refreshed = await this.productRepo.findById(id, tx);
      if (!refreshed) throw new NotFoundError('Product not found');
      return refreshed;
    });
  }

  async getLowStock(
    threshold: number,
    store?: StoreSlug,
  ): Promise<LowStockItem[]> {
    return this.productRepo.findLowStock(threshold, store);
  }

  async delete(id: string): Promise<void> {
    const existing = await this.productRepo.findById(id);
    if (!existing) {
      throw new NotFoundError('Product not found');
    }
    await this.productRepo.delete(id);
  }

  private async loadTopLevelCategory(id: string): Promise<CategoryEntity> {
    const category = await this.categoryRepo.findById(id);
    if (!category) {
      throw new NotFoundError('Category not found');
    }
    if (category.parentId) {
      throw new BadRequestError(
        'Products are filed under a top-level category; pass the subcategory as subcategoryId',
      );
    }
    return category;
  }

  /**
   * The category to use on each ticked storefront: the one sent for it, else
   * the one it already has (`keep`), else the main category. Each must be a
   * top-level category on that storefront; a subcategory must belong to it.
   */
  private async resolvePlacements(
    stores: StoreSlug[],
    main: CategoryEntity,
    mainSub: Placement,
    sent?: ProductPlacementInput[],
    keep?: ProductPlacementEntity[],
  ): Promise<ProductPlacementInput[]> {
    const loaded = new Map<string, CategoryEntity>([[main.id, main]]);
    const load = async (id: string) => {
      let c = loaded.get(id);
      if (!c) {
        c = await this.loadTopLevelCategory(id);
        loaded.set(id, c);
      }
      return c;
    };

    const out: ProductPlacementInput[] = [];
    for (const store of stores) {
      const given = sent?.find((p) => p.store === store);
      if (given) {
        const category = await load(given.categoryId);
        this.assertCategoryCoversStores(category, [store]);
        const sub = given.subcategoryId
          ? this.resolveSubcategory(category, { subcategoryId: given.subcategoryId })
          : undefined;
        out.push({ store, categoryId: category.id, subcategoryId: sub?.subcategoryId ?? null });
        continue;
      }
      const kept = keep?.find((p) => p.store === store);
      if (kept) {
        out.push({ store, categoryId: kept.categoryId, subcategoryId: kept.subcategoryId });
        continue;
      }
      this.assertCategoryCoversStores(main, [store]);
      out.push({ store, categoryId: main.id, subcategoryId: mainSub.subcategoryId });
    }
    return out;
  }

  /**
   * A product only shows on a storefront when its category is on that
   * storefront too, so every storefront ticked on the product must be one of
   * the category's. (Checking here keeps the checkbox honest.)
   */
  private assertCategoryCoversStores(
    category: CategoryEntity,
    stores: StoreSlug[],
  ): void {
    const missing = stores.filter((s) => !category.stores.includes(s));
    if (missing.length > 0) {
      throw new BadRequestError(
        `Category "${category.name}" is not on ${labelStores(missing)}. Add that storefront to the category first, or choose another category.`,
        { missingStores: missing, categoryStores: category.stores },
      );
    }
  }

  /**
   * Returns the subcategory to store, or undefined when the input does not
   * mention one. `subcategoryId` wins; the legacy `subcategory` name must
   * match one of the category's subcategories.
   */
  private resolveSubcategory(
    category: CategoryEntity,
    input: { subcategoryId?: string | null; subcategory?: string | null },
  ): Placement | undefined {
    const children = category.children ?? [];

    if (input.subcategoryId !== undefined) {
      if (input.subcategoryId === null) {
        return { subcategoryId: null, subcategory: null };
      }
      const child = children.find((c) => c.id === input.subcategoryId);
      if (!child) {
        throw new BadRequestError(
          `That subcategory does not belong to "${category.name}"`,
        );
      }
      return { subcategoryId: child.id, subcategory: child.name };
    }

    if (input.subcategory !== undefined) {
      if (input.subcategory === null) {
        return { subcategoryId: null, subcategory: null };
      }
      const wanted = input.subcategory.trim().toLowerCase();
      const child = children.find((c) => c.name.toLowerCase() === wanted);
      if (!child) {
        throw new BadRequestError(
          `"${category.name}" has no subcategory named "${input.subcategory}"`,
        );
      }
      return { subcategoryId: child.id, subcategory: child.name };
    }

    return undefined;
  }

  /** Returns the new storefront list, or a reason the change is not allowed. */
  private planStorefrontChange(
    product: ProductEntity,
    category: CategoryEntity,
    change: StorefrontChangeInput,
  ): StorefrontPlan | string {
    const conflicting = change.add.filter((s) => change.remove.includes(s));
    if (conflicting.length > 0) {
      return `Cannot both add and remove ${labelStores(conflicting)}`;
    }

    const missing = change.add.filter((s) => !category.stores.includes(s));
    if (missing.length > 0) {
      return `Category "${category.name}" is not on ${labelStores(missing)}`;
    }

    const next = [
      ...product.stores.filter((s) => !change.remove.includes(s)),
      ...change.add.filter((s) => !product.stores.includes(s)),
    ];
    if (product.status === 'Active' && next.length === 0) {
      return 'A published product must stay on at least one storefront. Move it to Draft first.';
    }

    return {
      next,
      removed: product.stores.filter((s) => change.remove.includes(s)),
    };
  }
}

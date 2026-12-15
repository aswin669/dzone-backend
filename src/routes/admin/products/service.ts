import type { ICategoryRepository } from '../../../domain/repositories/ICategoryRepository';
import type {
  IProductRepository,
  LowStockItem,
} from '../../../domain/repositories/IProductRepository';
import type {
  AdminActor,
  AdminProductListInput,
  CreateProductInput,
  IAdminProductService,
  QuickStockUpdateInput,
  UpdateProductInput,
  UpdateProductStatusInput,
} from '../../../domain/services/IAdminProductService';
import type { IInventoryService } from '../../../domain/services/IInventoryService';
import type {
  PaginatedResult,
  ProductEntity,
  StoreSlug,
} from '../../../domain/types/catalog';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from '../../../utils/errors';
import { computeDiscountPercent } from '../../../utils/store';
import { runTransaction } from '../../../utils/transaction';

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
    const stores = resolveStores(input.stores, input.store);
    if (!stores || stores.length === 0) {
      throw new BadRequestError('At least one storefront must be selected');
    }

    const category = await this.categoryRepo.findById(input.categoryId);
    if (!category) {
      throw new NotFoundError('Category not found');
    }
    const hasOverlap = stores.some((s) => category.stores.includes(s));
    if (!hasOverlap) {
      throw new BadRequestError(
        `Category "${category.name}" is only assigned to [${category.stores.join(', ')}]`,
      );
    }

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

    const { store: _legacyStore, stores: _stores, ...rest } = input;
    return runTransaction(async (tx) => {
      const created = await this.productRepo.create(
        {
          ...rest,
          stores,
          stock: totalStock,
          discount,
          variants,
        },
        tx,
      );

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
    const targetCategoryId = input.categoryId ?? existing.categoryId;

    if (targetStores.length === 0) {
      throw new BadRequestError('At least one storefront must be selected');
    }

    if (input.categoryId !== undefined || resolvedStores !== undefined) {
      const category = await this.categoryRepo.findById(targetCategoryId);
      if (!category) {
        throw new NotFoundError('Category not found');
      }
      const hasOverlap = targetStores.some((s) => category.stores.includes(s));
      if (!hasOverlap) {
        throw new BadRequestError(
          `Category "${category.name}" is only assigned to [${category.stores.join(', ')}]`,
        );
      }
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
        ...productFields
      } = input;
      const updated = await this.productRepo.update(
        id,
        {
          ...productFields,
          ...(resolvedStores !== undefined ? { stores: resolvedStores } : {}),
          ...(computedStock !== undefined ? { stock: computedStock } : {}),
          ...(computedDiscount !== undefined
            ? { discount: computedDiscount }
            : {}),
        },
        tx,
      );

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

    if (input.status === 'Active' && existing.stores.length === 0) {
      throw new BadRequestError(
        'At least one storefront must be assigned before publishing',
      );
    }

    return this.productRepo.updateStatusAndFeatured(id, input);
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
}

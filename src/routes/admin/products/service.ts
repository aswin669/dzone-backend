import type { ICategoryRepository } from '../../../domain/repositories/ICategoryRepository';
import type {
  IProductRepository,
  LowStockItem,
} from '../../../domain/repositories/IProductRepository';
import type {
  AdminProductListInput,
  CreateProductInput,
  IAdminProductService,
  QuickStockUpdateInput,
  UpdateProductInput,
  UpdateProductStatusInput,
} from '../../../domain/services/IAdminProductService';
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

export class AdminProductService implements IAdminProductService {
  constructor(
    private readonly productRepo: IProductRepository,
    private readonly categoryRepo: ICategoryRepository,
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

  async create(input: CreateProductInput): Promise<ProductEntity> {
    const category = await this.categoryRepo.findById(input.categoryId);
    if (!category) {
      throw new NotFoundError('Category not found');
    }
    if (category.store !== input.store) {
      throw new BadRequestError(
        `Category belongs to store "${category.store}", not "${input.store}"`,
      );
    }

    const existingSlug = await this.productRepo.findByStoreAndSlug(
      input.store,
      input.slug,
    );
    if (existingSlug) {
      throw new ConflictError(
        `Product slug "${input.slug}" already exists in store "${input.store}"`,
      );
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

    return runTransaction(async (tx) => {
      return this.productRepo.create(
        {
          ...input,
          stock: totalStock,
          discount,
          variants,
        },
        tx,
      );
    });
  }

  async update(
    id: string,
    input: UpdateProductInput,
  ): Promise<ProductEntity> {
    const existing = await this.productRepo.findById(id);
    if (!existing) {
      throw new NotFoundError('Product not found');
    }

    const targetStore = input.store ?? existing.store;
    const targetCategoryId = input.categoryId ?? existing.categoryId;

    if (input.categoryId !== undefined || input.store !== undefined) {
      const category = await this.categoryRepo.findById(targetCategoryId);
      if (!category) {
        throw new NotFoundError('Category not found');
      }
      if (category.store !== targetStore) {
        throw new BadRequestError(
          `Category belongs to store "${category.store}", not "${targetStore}"`,
        );
      }
    }

    const targetSlug = input.slug ?? existing.slug;
    if (targetStore !== existing.store || targetSlug !== existing.slug) {
      const duplicateSlug = await this.productRepo.findByStoreAndSlug(
        targetStore,
        targetSlug,
      );
      if (duplicateSlug && duplicateSlug.id !== id) {
        throw new ConflictError(
          `Product slug "${targetSlug}" already exists in store "${targetStore}"`,
        );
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

      const { variants: _variants, ...productFields } = input;
      return this.productRepo.update(
        id,
        {
          ...productFields,
          ...(computedStock !== undefined ? { stock: computedStock } : {}),
          ...(computedDiscount !== undefined
            ? { discount: computedDiscount }
            : {}),
        },
        tx,
      );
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

    return this.productRepo.updateStatusAndFeatured(id, input);
  }

  async updateStock(
    id: string,
    input: QuickStockUpdateInput,
  ): Promise<ProductEntity> {
    return runTransaction(async (tx) => {
      const existing = await this.productRepo.findById(id, tx);
      if (!existing) {
        throw new NotFoundError('Product not found');
      }

      if (input.variantId) {
        const ownsVariant = existing.variants?.some(
          (v) => v.id === input.variantId,
        );
        if (!ownsVariant) {
          throw new NotFoundError(
            'Variant not found for this product',
          );
        }

        await this.productRepo.updateVariantStock(
          input.variantId,
          input.stock,
          tx,
        );
        const { totalStock } = await this.productRepo.sumVariantStock(id, tx);
        return this.productRepo.update(id, { stock: totalStock }, tx);
      }

      return this.productRepo.update(id, { stock: input.stock }, tx);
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

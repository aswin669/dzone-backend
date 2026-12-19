import {
  Prisma,
  Product,
  ProductStatus as PrismaProductStatus,
  ProductVariant,
} from '@prisma/client';

import type {
  AdminProductFilter,
  CreateProductData,
  IProductRepository,
  LowStockItem,
  ProductVariantInput,
  StorefrontProductFilter,
  UpdateProductData,
} from '../../domain/repositories/IProductRepository';
import type {
  PaginatedResult,
  ProductDimensions,
  ProductEntity,
  ProductPlacementEntity,
  ProductPlacementInput,
  ProductStatus,
  ProductVariantEntity,
  StoreSlug,
} from '../../domain/types/catalog';
import {
  fromPrismaStore,
  primaryStoreFromRow,
  resolveStoresFromRow,
  toPrismaStore,
} from '../../utils/store';
import type { PrismaTransactionClient } from '../../utils/transaction';
import { prisma } from '../prisma';
import {
  inCategory,
  inSubcategoryNamed,
  placementInclude,
  visibleAnywhere,
  visibleOnStore,
} from './productPlacement';

type CategoryRef = { id: string; name: string; slug: string };

type ProductWithRelations = Product & {
  category?: CategoryRef;
  variants?: ProductVariant[];
  placements?: Array<{
    store: Product['store'] & {};
    categoryId: string;
    subcategoryId: string | null;
    category?: CategoryRef;
    subcategory?: CategoryRef | null;
  }>;
};

/** Includes used by every product read: main category, variants, placements. */
const productInclude = {
  category: { select: { id: true, name: true, slug: true } },
  variants: true,
  ...placementInclude,
} satisfies Prisma.ProductInclude;

/** One placement per storefront; missing rows fall back to the main category. */
function mapPlacements(row: ProductWithRelations, stores: StoreSlug[]): ProductPlacementEntity[] {
  const rows = new Map((row.placements ?? []).map((p) => [fromPrismaStore(p.store), p]));
  return stores.map((store) => {
    const p = rows.get(store);
    if (p) {
      return {
        store,
        categoryId: p.categoryId,
        ...(p.category ? { category: p.category } : {}),
        subcategoryId: p.subcategoryId,
        subcategory: p.subcategory?.name ?? null,
      };
    }
    return {
      store,
      categoryId: row.categoryId,
      ...(row.category ? { category: row.category } : {}),
      subcategoryId: row.subcategoryId,
      subcategory: row.subcategory,
    };
  });
}

function mapVariant(v: ProductVariant): ProductVariantEntity {
  return {
    id: v.id,
    productId: v.productId,
    size: v.size,
    color: v.color,
    sku: v.sku,
    price: v.price !== null ? Number(v.price) : null,
    stock: v.stock,
  };
}

/**
 * `forStore`: a storefront response, where the product's category fields
 * are those of that storefront's placement.
 */
function mapProduct(row: ProductWithRelations, forStore?: StoreSlug): ProductEntity {
  const stores = resolveStoresFromRow(row.stores, row.store);
  const placements = mapPlacements(row, stores);
  const here = forStore ? placements.find((p) => p.store === forStore) : undefined;
  return {
    id: row.id,
    store: stores[0] ?? null,
    stores,
    categoryId: here?.categoryId ?? row.categoryId,
    ...(here?.category ? { category: here.category } : row.category ? { category: row.category } : {}),
    subcategoryId: here ? here.subcategoryId : row.subcategoryId,
    subcategory: here ? here.subcategory : row.subcategory,
    placements,
    name: row.name,
    slug: row.slug,
    sku: row.sku,
    price: Number(row.price),
    oldPrice: row.oldPrice !== null ? Number(row.oldPrice) : null,
    discount: row.discount,
    stock: row.stock,
    status: row.status as ProductStatus,
    isFeatured: row.isFeatured,
    isBestseller: row.isBestseller,
    isNewArrival: row.isNewArrival,
    tag: row.tag,
    image: row.image,
    gallery: row.gallery,
    description: row.description,
    specs: (row.specs as Record<string, string> | null) ?? null,
    sizes: row.sizes,
    colors: row.colors,
    weight: row.weight,
    dimensions: (row.dimensions as ProductDimensions | null) ?? null,
    shippingWeightGrams: row.shippingWeightGrams ?? null,
    packageLengthCm: row.packageLengthCm == null ? null : Number(row.packageLengthCm),
    packageWidthCm: row.packageWidthCm == null ? null : Number(row.packageWidthCm),
    packageHeightCm: row.packageHeightCm == null ? null : Number(row.packageHeightCm),
    seoTitle: row.seoTitle,
    seoDescription: row.seoDescription,
    rating: row.rating,
    ratingCount: row.ratingCount,
    ...(row.variants ? { variants: row.variants.map(mapVariant) } : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class ProductRepository implements IProductRepository {
  async findAdminMany(
    filter: AdminProductFilter,
  ): Promise<PaginatedResult<ProductEntity>> {
    const where: Prisma.ProductWhereInput = {};
    if (filter.store) where.stores = { has: toPrismaStore(filter.store) };
    const and: Prisma.ProductWhereInput[] = [];
    if (filter.categoryId) and.push(inCategory({ id: filter.categoryId }, filter.store));
    if (filter.subcategoryId) and.push(inCategory({ id: filter.subcategoryId }, filter.store));
    if (filter.stock === 'out') where.stock = 0;
    if (filter.stock === 'in') where.stock = { gt: 0 };
    if (filter.stock === 'low') {
      where.stock = { gt: 0, lte: filter.lowStockThreshold ?? 5 };
    }
    if (filter.subcategory) and.push(inSubcategoryNamed(filter.subcategory, filter.store));
    if (and.length) where.AND = and;
    if (filter.status) where.status = filter.status as PrismaProductStatus;
    if (filter.isFeatured !== undefined) where.isFeatured = filter.isFeatured;
    if (filter.isBestseller !== undefined) {
      where.isBestseller = filter.isBestseller;
    }
    if (filter.isNewArrival !== undefined) {
      where.isNewArrival = filter.isNewArrival;
    }
    if (filter.lowStock) {
      const threshold = filter.lowStockThreshold ?? 5;
      where.OR = [
        { stock: { lte: threshold } },
        { variants: { some: { stock: { lte: threshold } } } },
      ];
    }
    if (filter.search) {
      const searchConditions: Prisma.ProductWhereInput[] = [
        { name: { contains: filter.search, mode: 'insensitive' } },
        { sku: { contains: filter.search, mode: 'insensitive' } },
        { slug: { contains: filter.search, mode: 'insensitive' } },
      ];
      if (where.OR) {
        where.AND = [...and, { OR: where.OR }, { OR: searchConditions }];
        delete where.OR;
      } else {
        where.OR = searchConditions;
      }
    }

    const skip = (filter.page - 1) * filter.limit;
    const [rows, total] = await Promise.all([
      prisma.product.findMany({
        where,
        skip,
        take: filter.limit,
        orderBy: { createdAt: 'desc' },
        include: productInclude,
      }),
      prisma.product.count({ where }),
    ]);

    return {
      items: rows.map((r) => mapProduct(r)),
      meta: {
        page: filter.page,
        limit: filter.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / filter.limit)),
      },
    };
  }

  async findStorefrontMany(
    filter: StorefrontProductFilter,
  ): Promise<PaginatedResult<ProductEntity>> {
    // Visibility, category and subcategory use the storefront's own
    // placement (see productPlacement.ts).
    const and: Prisma.ProductWhereInput[] = [
      filter.store ? visibleOnStore(filter.store) : visibleAnywhere(),
    ];
    if (filter.category) {
      // `category` may name a top-level category or one of its subcategories.
      and.push(
        inCategory({ OR: [{ id: filter.category }, { slug: filter.category }] }, filter.store, {
          visibleSubcategory: true,
        }),
      );
    }
    if (filter.subcategory) and.push(inSubcategoryNamed(filter.subcategory, filter.store));
    const where: Prisma.ProductWhereInput = { AND: and };

    if (filter.isFeatured !== undefined) where.isFeatured = filter.isFeatured;
    if (filter.isBestseller !== undefined) {
      where.isBestseller = filter.isBestseller;
    }
    if (filter.isNewArrival !== undefined) {
      where.isNewArrival = filter.isNewArrival;
    }
    if (filter.minPrice !== undefined || filter.maxPrice !== undefined) {
      where.price = {};
      if (filter.minPrice !== undefined) where.price.gte = filter.minPrice;
      if (filter.maxPrice !== undefined) where.price.lte = filter.maxPrice;
    }
    if (filter.search) {
      where.OR = [
        { name: { contains: filter.search, mode: 'insensitive' } },
        { description: { contains: filter.search, mode: 'insensitive' } },
        { tag: { contains: filter.search, mode: 'insensitive' } },
      ];
    }

    let orderBy: Prisma.ProductOrderByWithRelationInput = { createdAt: 'desc' };
    switch (filter.sort) {
      case 'price_asc':
        orderBy = { price: 'asc' };
        break;
      case 'price_desc':
        orderBy = { price: 'desc' };
        break;
      case 'rating':
        orderBy = { rating: 'desc' };
        break;
      case 'newest':
      default:
        orderBy = { createdAt: 'desc' };
        break;
    }

    const skip = (filter.page - 1) * filter.limit;
    const [rows, total] = await Promise.all([
      prisma.product.findMany({
        where,
        skip,
        take: filter.limit,
        orderBy,
        include: productInclude,
      }),
      prisma.product.count({ where }),
    ]);

    return {
      items: rows.map((r) => mapProduct(r, filter.store)),
      meta: {
        page: filter.page,
        limit: filter.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / filter.limit)),
      },
    };
  }

  async findBestsellers(
    limit: number,
    store?: StoreSlug,
  ): Promise<ProductEntity[]> {
    const where: Prisma.ProductWhereInput = {
      isBestseller: true,
      AND: [store ? visibleOnStore(store) : visibleAnywhere()],
    };

    const rows = await prisma.product.findMany({
      where,
      take: limit,
      orderBy: [{ rating: 'desc' }, { createdAt: 'desc' }],
      include: productInclude,
    });
    return rows.map((r) => mapProduct(r, store));
  }

  async findDiscounted(store: StoreSlug, limit: number): Promise<ProductEntity[]> {
    // The saving (oldPrice - price) can't be ordered on in Prisma, so read the
    // discounted products and sort here. A storefront has hundreds at most.
    const rows = await prisma.product.findMany({
      where: {
        AND: [visibleOnStore(store)],
        oldPrice: { not: null },
        price: { lt: prisma.product.fields.oldPrice },
      },
      orderBy: { updatedAt: 'desc' },
      take: 500,
      include: productInclude,
    });
    const saving = (r: (typeof rows)[number]) => 1 - Number(r.price) / Number(r.oldPrice);
    return rows
      .sort((a, b) => saving(b) - saving(a))
      .slice(0, limit)
      .map((r) => mapProduct(r, store));
  }

  async countAtOrBelowPrices(
    store: StoreSlug,
    ceilings: number[],
  ): Promise<Map<number, number>> {
    const counts = await Promise.all(
      ceilings.map((max) =>
        prisma.product.count({
          where: { AND: [visibleOnStore(store)], price: { lte: max } },
        }),
      ),
    );
    return new Map(ceilings.map((max, i) => [max, counts[i]]));
  }

  async findById(
    id: string,
    tx?: PrismaTransactionClient,
  ): Promise<ProductEntity | null> {
    const client = tx ?? prisma;
    const row = await client.product.findUnique({
      where: { id },
      include: productInclude,
    });
    return row ? mapProduct(row) : null;
  }

  async findActiveByIdOrSlug(
    idOrSlug: string,
    store?: StoreSlug,
  ): Promise<ProductEntity | null> {
    const where: Prisma.ProductWhereInput = {
      AND: [
        store ? visibleOnStore(store) : visibleAnywhere(),
        { OR: [{ id: idOrSlug }, { slug: idOrSlug }] },
      ],
    };

    const row = await prisma.product.findFirst({
      where,
      include: productInclude,
    });
    return row ? mapProduct(row, store) : null;
  }

  async findBySlug(slug: string): Promise<ProductEntity | null> {
    const row = await prisma.product.findUnique({
      where: { slug },
    });
    return row ? mapProduct(row) : null;
  }

  async findBySku(sku: string): Promise<ProductEntity | null> {
    const row = await prisma.product.findUnique({ where: { sku } });
    return row ? mapProduct(row) : null;
  }

  async findByIds(ids: string[]): Promise<ProductEntity[]> {
    if (ids.length === 0) return [];
    const rows = await prisma.product.findMany({
      where: { id: { in: ids } },
      include: {
        variants: true,
      },
    });
    return rows.map((r) => mapProduct(r));
  }

  async create(
    data: CreateProductData,
    tx?: PrismaTransactionClient,
  ): Promise<ProductEntity> {
    const client = tx ?? prisma;
    const prismaStores = data.stores.map(toPrismaStore);
    const row = await client.product.create({
      data: {
        store: prismaStores[0] ?? null,
        stores: prismaStores,
        categoryId: data.categoryId,
        subcategoryId: data.subcategoryId ?? null,
        subcategory: data.subcategory ?? null,
        name: data.name,
        slug: data.slug,
        sku: data.sku,
        price: data.price,
        oldPrice: data.oldPrice ?? null,
        discount: data.discount ?? null,
        stock: data.stock,
        status:
          (data.status as PrismaProductStatus) ?? PrismaProductStatus.Active,
        isFeatured: data.isFeatured ?? false,
        isBestseller: data.isBestseller ?? false,
        isNewArrival: data.isNewArrival ?? false,
        tag: data.tag ?? null,
        image: data.image,
        gallery: data.gallery ?? [],
        description: data.description ?? null,
        specs: data.specs
          ? (data.specs as Prisma.InputJsonValue)
          : Prisma.JsonNull,
        sizes: data.sizes ?? [],
        colors: data.colors ?? [],
        weight: data.weight ?? null,
        dimensions: data.dimensions
          ? (data.dimensions as Prisma.InputJsonValue)
          : Prisma.JsonNull,
        shippingWeightGrams: data.shippingWeightGrams ?? null,
        packageLengthCm: data.packageLengthCm ?? null,
        packageWidthCm: data.packageWidthCm ?? null,
        packageHeightCm: data.packageHeightCm ?? null,
        seoTitle: data.seoTitle ?? null,
        seoDescription: data.seoDescription ?? null,
        ...(data.variants && data.variants.length > 0
          ? {
              variants: {
                create: data.variants.map((v) => ({
                  size: v.size ?? null,
                  color: v.color ?? null,
                  sku: v.sku ?? null,
                  price: v.price ?? null,
                  stock: v.stock,
                })),
              },
            }
          : {}),
      },
      include: productInclude,
    });
    return mapProduct(row);
  }

  async update(
    id: string,
    data: UpdateProductData,
    tx?: PrismaTransactionClient,
  ): Promise<ProductEntity> {
    const client = tx ?? prisma;
    const updateData: Prisma.ProductUpdateInput = {};

    if (data.stores !== undefined) {
      const prismaStores = data.stores.map(toPrismaStore);
      updateData.stores = prismaStores;
      updateData.store = prismaStores[0] ?? null;
    }
    if (data.categoryId !== undefined) {
      updateData.category = { connect: { id: data.categoryId } };
    }
    if (data.subcategory !== undefined) updateData.subcategory = data.subcategory;
    if (data.subcategoryId !== undefined) {
      updateData.subcategoryRef = data.subcategoryId
        ? { connect: { id: data.subcategoryId } }
        : { disconnect: true };
    }
    if (data.name !== undefined) updateData.name = data.name;
    if (data.slug !== undefined) updateData.slug = data.slug;
    if (data.sku !== undefined) updateData.sku = data.sku;
    if (data.price !== undefined) updateData.price = data.price;
    if (data.oldPrice !== undefined) updateData.oldPrice = data.oldPrice;
    if (data.discount !== undefined) updateData.discount = data.discount;
    if (data.stock !== undefined) updateData.stock = data.stock;
    if (data.status !== undefined) {
      updateData.status = data.status as PrismaProductStatus;
    }
    if (data.isFeatured !== undefined) updateData.isFeatured = data.isFeatured;
    if (data.isBestseller !== undefined) {
      updateData.isBestseller = data.isBestseller;
    }
    if (data.isNewArrival !== undefined) {
      updateData.isNewArrival = data.isNewArrival;
    }
    if (data.tag !== undefined) updateData.tag = data.tag;
    if (data.image !== undefined) updateData.image = data.image;
    if (data.gallery !== undefined) updateData.gallery = data.gallery;
    if (data.description !== undefined) updateData.description = data.description;
    if (data.specs !== undefined) {
      updateData.specs = data.specs
        ? (data.specs as Prisma.InputJsonValue)
        : Prisma.JsonNull;
    }
    if (data.sizes !== undefined) updateData.sizes = data.sizes;
    if (data.colors !== undefined) updateData.colors = data.colors;
    if (data.weight !== undefined) updateData.weight = data.weight;
    if (data.dimensions !== undefined) {
      updateData.dimensions = data.dimensions
        ? (data.dimensions as Prisma.InputJsonValue)
        : Prisma.JsonNull;
    }
    if (data.shippingWeightGrams !== undefined) updateData.shippingWeightGrams = data.shippingWeightGrams;
    if (data.packageLengthCm !== undefined) updateData.packageLengthCm = data.packageLengthCm;
    if (data.packageWidthCm !== undefined) updateData.packageWidthCm = data.packageWidthCm;
    if (data.packageHeightCm !== undefined) updateData.packageHeightCm = data.packageHeightCm;
    if (data.seoTitle !== undefined) updateData.seoTitle = data.seoTitle;
    if (data.seoDescription !== undefined) {
      updateData.seoDescription = data.seoDescription;
    }

    const row = await client.product.update({
      where: { id },
      data: updateData,
      include: productInclude,
    });
    return mapProduct(row);
  }

  async replaceVariants(
    productId: string,
    variants: ProductVariantInput[],
    tx?: PrismaTransactionClient,
  ): Promise<ProductVariantEntity[]> {
    const client = tx ?? prisma;
    await client.productVariant.deleteMany({ where: { productId } });

    if (variants.length === 0) return [];

    await client.productVariant.createMany({
      data: variants.map((v) => ({
        productId,
        size: v.size ?? null,
        color: v.color ?? null,
        sku: v.sku ?? null,
        price: v.price ?? null,
        stock: v.stock,
      })),
    });

    const created = await client.productVariant.findMany({
      where: { productId },
    });
    return created.map(mapVariant);
  }

  async updateVariantStock(
    variantId: string,
    stock: number,
    tx?: PrismaTransactionClient,
  ): Promise<ProductVariantEntity> {
    const client = tx ?? prisma;
    const row = await client.productVariant.update({
      where: { id: variantId },
      data: { stock },
    });
    return mapVariant(row);
  }

  async setPlacements(
    productId: string,
    placements: ProductPlacementInput[],
    tx?: PrismaTransactionClient,
  ): Promise<void> {
    const client = tx ?? prisma;
    await client.productPlacement.deleteMany({ where: { productId } });
    if (placements.length === 0) return;
    await client.productPlacement.createMany({
      data: placements.map((p) => ({
        productId,
        store: toPrismaStore(p.store),
        categoryId: p.categoryId,
        subcategoryId: p.subcategoryId ?? null,
      })),
    });
  }

  async detachFromStorefronts(
    productId: string,
    stores: StoreSlug[],
    tx: PrismaTransactionClient,
  ): Promise<void> {
    if (stores.length === 0) return;
    const prismaStores = stores.map(toPrismaStore);

    await tx.limitedDeal.updateMany({
      where: { productId, store: { in: prismaStores }, isActive: true },
      data: { isActive: false },
    });

    const sales = await tx.flashSale.findMany({
      where: { store: { in: prismaStores }, productIds: { has: productId } },
      select: { id: true, productIds: true },
    });
    for (const sale of sales) {
      await tx.flashSale.update({
        where: { id: sale.id },
        data: { productIds: sale.productIds.filter((id) => id !== productId) },
      });
    }
  }

  async isPurchasableInStore(
    productId: string,
    store: StoreSlug,
    tx?: PrismaTransactionClient,
  ): Promise<boolean> {
    const client = tx ?? prisma;
    // Same visibility rule as findStorefrontMany, so a customer can only buy
    // what the storefront actually shows.
    const count = await client.product.count({
      where: { id: productId, AND: [visibleOnStore(store)] },
    });
    return count > 0;
  }

  async sumVariantStock(
    productId: string,
    tx?: PrismaTransactionClient,
  ): Promise<{ hasVariants: boolean; totalStock: number }> {
    const client = tx ?? prisma;
    const agg = await client.productVariant.aggregate({
      where: { productId },
      _count: { id: true },
      _sum: { stock: true },
    });
    return {
      hasVariants: agg._count.id > 0,
      totalStock: agg._sum.stock ?? 0,
    };
  }

  async updateStatusAndFeatured(
    id: string,
    data: { status?: ProductStatus; isFeatured?: boolean },
  ): Promise<ProductEntity> {
    const row = await prisma.product.update({
      where: { id },
      data: {
        ...(data.status !== undefined
          ? { status: data.status as PrismaProductStatus }
          : {}),
        ...(data.isFeatured !== undefined
          ? { isFeatured: data.isFeatured }
          : {}),
      },
      include: productInclude,
    });
    return mapProduct(row);
  }

  async findLowStock(
    threshold: number,
    store?: StoreSlug,
  ): Promise<LowStockItem[]> {
    const storeWhere = store ? { stores: { has: toPrismaStore(store) } } : {};

    const products = await prisma.product.findMany({
      where: {
        ...storeWhere,
        OR: [
          { stock: { lte: threshold } },
          { variants: { some: { stock: { lte: threshold } } } },
        ],
      },
      include: {
        variants: true,
      },
      orderBy: { stock: 'asc' },
    });

    const items: LowStockItem[] = [];
    for (const p of products) {
      const resolvedStore = primaryStoreFromRow(p.stores, p.store);
      if (p.variants.length > 0) {
        for (const v of p.variants) {
          if (v.stock <= threshold) {
            items.push({
              productId: p.id,
              productName: p.name,
              store: resolvedStore,
              sku: p.sku,
              productStock: p.stock,
              variantId: v.id,
              variantSku: v.sku,
              size: v.size,
              color: v.color,
              stock: v.stock,
            });
          }
        }
      } else if (p.stock <= threshold) {
        items.push({
          productId: p.id,
          productName: p.name,
          store: resolvedStore,
          sku: p.sku,
          productStock: p.stock,
          variantId: null,
          variantSku: null,
          size: null,
          color: null,
          stock: p.stock,
        });
      }
    }

    return items;
  }

  async delete(id: string): Promise<void> {
    await prisma.product.delete({ where: { id } });
  }
}

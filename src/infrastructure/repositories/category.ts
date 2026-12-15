import {
  Category,
  CategoryStatus as PrismaCategoryStatus,
  Prisma,
  ProductStatus as PrismaProductStatus,
} from '@prisma/client';

import type {
  CategoryFilter,
  CreateCategoryData,
  ICategoryRepository,
  UpdateCategoryData,
} from '../../domain/repositories/ICategoryRepository';
import type {
  CategoryEntity,
  CategoryStatus,
  CategoryStoreImpact,
  StoreSlug,
} from '../../domain/types/catalog';
import { resolveStoresFromRow, toPrismaStore } from '../../utils/store';
import type { PrismaTransactionClient } from '../../utils/transaction';
import { prisma } from '../prisma';

type CategoryCounts = { products?: number; subcategoryProducts?: number };

type CategoryRow = Category & {
  _count?: CategoryCounts;
  children?: Array<Category & { _count?: CategoryCounts }>;
};

const ORDER: Prisma.CategoryOrderByWithRelationInput[] = [
  { sortOrder: 'asc' },
  { name: 'asc' },
];

function mapCategory(row: CategoryRow): CategoryEntity {
  const stores = resolveStoresFromRow(row.stores, row.store);
  // A top-level category counts products filed under it; a subcategory
  // counts products that use it as their subcategory.
  const count = row.parentId
    ? row._count?.subcategoryProducts
    : row._count?.products;
  const children = row.children?.map((c) => mapCategory(c));

  return {
    id: row.id,
    store: stores[0] ?? null,
    stores,
    name: row.name,
    slug: row.slug,
    icon: row.icon,
    image: row.image,
    bannerImage: row.bannerImage,
    description: row.description,
    subcategories: children ? children.map((c) => c.name) : row.subcategories,
    status: row.status as CategoryStatus,
    isVisible: row.isVisible,
    sortOrder: row.sortOrder,
    seoTitle: row.seoTitle,
    seoDescription: row.seoDescription,
    parentId: row.parentId,
    ...(children ? { children } : {}),
    ...(count !== undefined ? { productCount: count } : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Builds the `include` that loads counts and (filtered) children. */
function buildInclude(opts: {
  store?: StoreSlug;
  onlyVisible?: boolean;
  onlyActiveProductsCount?: boolean;
}) {
  const productWhere: Prisma.ProductWhereInput | undefined =
    opts.onlyActiveProductsCount
      ? {
          status: PrismaProductStatus.Active,
          ...(opts.store ? { stores: { has: toPrismaStore(opts.store) } } : {}),
        }
      : undefined;

  return {
    _count: {
      select: {
        products: productWhere ? { where: productWhere } : true,
        subcategoryProducts: productWhere ? { where: productWhere } : true,
      },
    },
    children: {
      where: opts.onlyVisible
        ? { status: PrismaCategoryStatus.Active, isVisible: true }
        : undefined,
      orderBy: ORDER,
      include: {
        _count: {
          select: {
            subcategoryProducts: productWhere ? { where: productWhere } : true,
          },
        },
      },
    },
  } satisfies Prisma.CategoryInclude;
}

export class CategoryRepository implements ICategoryRepository {
  async findMany(filter: CategoryFilter): Promise<CategoryEntity[]> {
    const where: Prisma.CategoryWhereInput = { parentId: null };

    if (filter.store) {
      where.stores = { has: toPrismaStore(filter.store) };
    }
    if (filter.status) {
      where.status = filter.status as PrismaCategoryStatus;
    }
    if (filter.onlyVisible) {
      where.isVisible = true;
    }
    if (filter.search) {
      where.OR = [
        { name: { contains: filter.search, mode: 'insensitive' } },
        { slug: { contains: filter.search, mode: 'insensitive' } },
        { description: { contains: filter.search, mode: 'insensitive' } },
        {
          children: {
            some: { name: { contains: filter.search, mode: 'insensitive' } },
          },
        },
      ];
    }

    const rows = await prisma.category.findMany({
      where,
      orderBy: ORDER,
      include: buildInclude(filter),
    });
    return rows.map(mapCategory);
  }

  async findById(
    id: string,
    tx?: PrismaTransactionClient,
  ): Promise<CategoryEntity | null> {
    const client = tx ?? prisma;
    const row = await client.category.findUnique({
      where: { id },
      include: buildInclude({}),
    });
    return row ? mapCategory(row) : null;
  }

  async findBySlug(
    slug: string,
    tx?: PrismaTransactionClient,
  ): Promise<CategoryEntity | null> {
    const client = tx ?? prisma;
    const row = await client.category.findUnique({ where: { slug } });
    return row ? mapCategory(row) : null;
  }

  async findActiveBySlug(
    slug: string,
    store?: StoreSlug,
  ): Promise<CategoryEntity | null> {
    const visible: Prisma.CategoryWhereInput = {
      status: PrismaCategoryStatus.Active,
      isVisible: true,
      ...(store ? { stores: { has: toPrismaStore(store) } } : {}),
    };
    // A subcategory is only reachable while its parent is reachable too.
    const where: Prisma.CategoryWhereInput = {
      slug,
      ...visible,
      OR: [{ parentId: null }, { parent: visible }],
    };

    const row = await prisma.category.findFirst({
      where,
      include: buildInclude({
        store,
        onlyVisible: true,
        onlyActiveProductsCount: true,
      }),
    });
    return row ? mapCategory(row) : null;
  }

  async findChildByName(
    parentId: string,
    name: string,
    tx?: PrismaTransactionClient,
  ): Promise<CategoryEntity | null> {
    const client = tx ?? prisma;
    const row = await client.category.findFirst({
      where: {
        parentId,
        name: { equals: name.trim(), mode: 'insensitive' },
      },
    });
    return row ? mapCategory(row) : null;
  }

  async countProducts(
    categoryId: string,
    tx?: PrismaTransactionClient,
  ): Promise<number> {
    const client = tx ?? prisma;
    return client.product.count({
      where: { OR: [{ categoryId }, { subcategoryId: categoryId }] },
    });
  }

  async create(
    data: CreateCategoryData,
    tx?: PrismaTransactionClient,
  ): Promise<CategoryEntity> {
    const client = tx ?? prisma;
    const prismaStores = data.stores.map(toPrismaStore);
    const row = await client.category.create({
      data: {
        store: prismaStores[0] ?? null,
        stores: prismaStores,
        parentId: data.parentId ?? null,
        name: data.name,
        slug: data.slug,
        icon: data.icon ?? null,
        image: data.image ?? null,
        bannerImage: data.bannerImage ?? null,
        description: data.description ?? null,
        status:
          (data.status as PrismaCategoryStatus) ?? PrismaCategoryStatus.Active,
        isVisible: data.isVisible ?? true,
        sortOrder: data.sortOrder ?? 0,
        seoTitle: data.seoTitle ?? null,
        seoDescription: data.seoDescription ?? null,
      },
      include: buildInclude({}),
    });
    return mapCategory(row);
  }

  async update(
    id: string,
    data: UpdateCategoryData,
    tx?: PrismaTransactionClient,
  ): Promise<CategoryEntity> {
    const client = tx ?? prisma;
    const updateData: Prisma.CategoryUpdateInput = {};
    if (data.stores !== undefined) {
      const prismaStores = data.stores.map(toPrismaStore);
      updateData.stores = prismaStores;
      updateData.store = prismaStores[0] ?? null;
    }
    if (data.name !== undefined) updateData.name = data.name;
    if (data.slug !== undefined) updateData.slug = data.slug;
    if (data.icon !== undefined) updateData.icon = data.icon;
    if (data.image !== undefined) updateData.image = data.image;
    if (data.bannerImage !== undefined) updateData.bannerImage = data.bannerImage;
    if (data.description !== undefined) updateData.description = data.description;
    if (data.status !== undefined) {
      updateData.status = data.status as PrismaCategoryStatus;
    }
    if (data.isVisible !== undefined) updateData.isVisible = data.isVisible;
    if (data.sortOrder !== undefined) updateData.sortOrder = data.sortOrder;
    if (data.seoTitle !== undefined) updateData.seoTitle = data.seoTitle;
    if (data.seoDescription !== undefined) {
      updateData.seoDescription = data.seoDescription;
    }

    const row = await client.category.update({
      where: { id },
      data: updateData,
      include: buildInclude({}),
    });
    return mapCategory(row);
  }

  async updateStatus(
    id: string,
    status: CategoryStatus,
  ): Promise<CategoryEntity> {
    const row = await prisma.category.update({
      where: { id },
      data: { status: status as PrismaCategoryStatus },
      include: buildInclude({}),
    });
    return mapCategory(row);
  }

  async delete(id: string, tx?: PrismaTransactionClient): Promise<void> {
    const client = tx ?? prisma;
    await client.category.delete({ where: { id } });
  }

  async setChildrenStores(
    parentId: string,
    stores: StoreSlug[],
    tx?: PrismaTransactionClient,
  ): Promise<void> {
    const client = tx ?? prisma;
    const prismaStores = stores.map(toPrismaStore);
    await client.category.updateMany({
      where: { parentId },
      data: { stores: prismaStores, store: prismaStores[0] ?? null },
    });
  }

  async syncLegacySubcategoryNames(
    parentId: string,
    tx?: PrismaTransactionClient,
  ): Promise<void> {
    const client = tx ?? prisma;
    const children = await client.category.findMany({
      where: { parentId },
      orderBy: ORDER,
      select: { name: true },
    });
    await client.category.update({
      where: { id: parentId },
      data: { subcategories: children.map((c) => c.name) },
    });
  }

  async syncProductSubcategoryName(
    subcategoryId: string,
    name: string,
    tx?: PrismaTransactionClient,
  ): Promise<void> {
    const client = tx ?? prisma;
    await client.product.updateMany({
      where: { subcategoryId },
      data: { subcategory: name },
    });
  }

  async getStoreImpact(
    categoryId: string,
    store: StoreSlug,
  ): Promise<CategoryStoreImpact> {
    const prismaStore = toPrismaStore(store);
    const inCategory: Prisma.ProductWhereInput[] = [
      { categoryId },
      { subcategoryId: categoryId },
    ];
    const base: Prisma.ProductWhereInput = {
      OR: inCategory,
      stores: { has: prismaStore },
    };

    const [productsAffected, publishedProductsAffected, publishedOnly, sample] =
      await Promise.all([
        prisma.product.count({ where: base }),
        prisma.product.count({
          where: { ...base, status: PrismaProductStatus.Active },
        }),
        prisma.product.count({
          where: {
            OR: inCategory,
            status: PrismaProductStatus.Active,
            stores: { equals: [prismaStore] },
          },
        }),
        prisma.product.findMany({
          where: base,
          select: { id: true, name: true, sku: true },
          orderBy: { name: 'asc' },
          take: 10,
        }),
      ]);

    return {
      categoryId,
      store,
      productsAffected,
      publishedProductsAffected,
      publishedOnlyOnThisStore: publishedOnly,
      sample,
    };
  }
}

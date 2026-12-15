import { Category, CategoryStatus as PrismaCategoryStatus, Prisma } from '@prisma/client';

import type {
  CategoryFilter,
  CreateCategoryData,
  ICategoryRepository,
  UpdateCategoryData,
} from '../../domain/repositories/ICategoryRepository';
import type { CategoryEntity, CategoryStatus, StoreSlug } from '../../domain/types/catalog';
import { resolveStoresFromRow, toPrismaStore } from '../../utils/store';
import { prisma } from '../prisma';

function mapCategory(
  row: Category & { _count?: { products: number } },
): CategoryEntity {
  const stores = resolveStoresFromRow(row.stores, row.store);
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
    subcategories: row.subcategories,
    status: row.status as CategoryStatus,
    isVisible: row.isVisible,
    sortOrder: row.sortOrder,
    ...(row._count !== undefined ? { productCount: row._count.products } : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class CategoryRepository implements ICategoryRepository {
  async findMany(filter: CategoryFilter): Promise<CategoryEntity[]> {
    const where: Prisma.CategoryWhereInput = {};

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
      ];
    }

    const rows = await prisma.category.findMany({
      where,
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: {
        _count: {
          select: {
            products: filter.onlyActiveProductsCount
              ? {
                  where: {
                    status: 'Active',
                    ...(filter.store
                      ? { stores: { has: toPrismaStore(filter.store) } }
                      : {}),
                  },
                }
              : true,
          },
        },
      },
    });

    return rows.map(mapCategory);
  }

  async findById(id: string): Promise<CategoryEntity | null> {
    const row = await prisma.category.findUnique({
      where: { id },
      include: {
        _count: {
          select: { products: true },
        },
      },
    });
    return row ? mapCategory(row) : null;
  }

  async findBySlug(slug: string): Promise<CategoryEntity | null> {
    const row = await prisma.category.findUnique({
      where: { slug },
    });
    return row ? mapCategory(row) : null;
  }

  async findActiveBySlug(
    slug: string,
    store?: StoreSlug,
  ): Promise<CategoryEntity | null> {
    const where: Prisma.CategoryWhereInput = {
      slug,
      status: PrismaCategoryStatus.Active,
      isVisible: true,
    };
    if (store) {
      where.stores = { has: toPrismaStore(store) };
    }

    const row = await prisma.category.findFirst({
      where,
      include: {
        _count: {
          select: {
            products: {
              where: {
                status: 'Active',
                ...(store ? { stores: { has: toPrismaStore(store) } } : {}),
              },
            },
          },
        },
      },
    });
    return row ? mapCategory(row) : null;
  }

  async countProducts(categoryId: string): Promise<number> {
    return prisma.product.count({ where: { categoryId } });
  }

  async create(data: CreateCategoryData): Promise<CategoryEntity> {
    const prismaStores = data.stores.map(toPrismaStore);
    const row = await prisma.category.create({
      data: {
        store: prismaStores[0],
        stores: prismaStores,
        name: data.name,
        slug: data.slug,
        icon: data.icon ?? null,
        image: data.image ?? null,
        bannerImage: data.bannerImage ?? null,
        description: data.description ?? null,
        subcategories: data.subcategories ?? [],
        status:
          (data.status as PrismaCategoryStatus) ?? PrismaCategoryStatus.Active,
        isVisible: data.isVisible ?? true,
        sortOrder: data.sortOrder ?? 0,
      },
      include: {
        _count: { select: { products: true } },
      },
    });
    return mapCategory(row);
  }

  async update(id: string, data: UpdateCategoryData): Promise<CategoryEntity> {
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
    if (data.subcategories !== undefined) {
      updateData.subcategories = data.subcategories;
    }
    if (data.status !== undefined) {
      updateData.status = data.status as PrismaCategoryStatus;
    }
    if (data.isVisible !== undefined) updateData.isVisible = data.isVisible;
    if (data.sortOrder !== undefined) updateData.sortOrder = data.sortOrder;

    const row = await prisma.category.update({
      where: { id },
      data: updateData,
      include: {
        _count: { select: { products: true } },
      },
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
      include: {
        _count: { select: { products: true } },
      },
    });
    return mapCategory(row);
  }

  async delete(id: string): Promise<void> {
    await prisma.category.delete({ where: { id } });
  }
}

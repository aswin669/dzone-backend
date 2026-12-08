import { Category, CategoryStatus as PrismaCategoryStatus, Prisma } from '@prisma/client';

import type {
  CategoryFilter,
  CreateCategoryData,
  ICategoryRepository,
  UpdateCategoryData,
} from '../../domain/repositories/ICategoryRepository';
import type { CategoryEntity, CategoryStatus, StoreSlug } from '../../domain/types/catalog';
import { fromPrismaStore, toPrismaStore } from '../../utils/store';
import { prisma } from '../prisma';

function mapCategory(
  row: Category & { _count?: { products: number } },
): CategoryEntity {
  return {
    id: row.id,
    store: fromPrismaStore(row.store),
    name: row.name,
    slug: row.slug,
    icon: row.icon,
    image: row.image,
    description: row.description,
    subcategories: row.subcategories,
    status: row.status as CategoryStatus,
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
      where.store = toPrismaStore(filter.store);
    }
    if (filter.status) {
      where.status = filter.status as PrismaCategoryStatus;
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
              ? { where: { status: 'Active' } }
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

  async findByStoreAndSlug(
    store: StoreSlug,
    slug: string,
  ): Promise<CategoryEntity | null> {
    const row = await prisma.category.findUnique({
      where: {
        store_slug: {
          store: toPrismaStore(store),
          slug,
        },
      },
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
    };
    if (store) {
      where.store = toPrismaStore(store);
    }

    const row = await prisma.category.findFirst({
      where,
      include: {
        _count: {
          select: {
            products: { where: { status: 'Active' } },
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
    const row = await prisma.category.create({
      data: {
        store: toPrismaStore(data.store),
        name: data.name,
        slug: data.slug,
        icon: data.icon ?? null,
        image: data.image ?? null,
        description: data.description ?? null,
        subcategories: data.subcategories ?? [],
        status: (data.status as PrismaCategoryStatus) ?? PrismaCategoryStatus.Active,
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
    if (data.store !== undefined) updateData.store = toPrismaStore(data.store);
    if (data.name !== undefined) updateData.name = data.name;
    if (data.slug !== undefined) updateData.slug = data.slug;
    if (data.icon !== undefined) updateData.icon = data.icon;
    if (data.image !== undefined) updateData.image = data.image;
    if (data.description !== undefined) updateData.description = data.description;
    if (data.subcategories !== undefined) {
      updateData.subcategories = data.subcategories;
    }
    if (data.status !== undefined) {
      updateData.status = data.status as PrismaCategoryStatus;
    }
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

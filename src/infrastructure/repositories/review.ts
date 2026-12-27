import {
  Prisma,
  Review,
  ReviewStatus as PrismaReviewStatus,
  StoreType,
} from '@prisma/client';

import type {
  AdminReviewFilter,
  CreateReviewData,
  IReviewRepository,
} from '../../domain/repositories/IReviewRepository';
import type { PaginatedResult, StoreSlug } from '../../domain/types/catalog';
import type { ReviewEntity, ReviewStatus } from '../../domain/types/review';
import { primaryStoreFromRow, toPrismaStore } from '../../utils/store';
import type { PrismaTransactionClient } from '../../utils/transaction';
import { prisma } from '../prisma';

type ReviewWithProduct = Review & {
  product?: {
    id: string;
    name: string;
    slug?: string;
    store: StoreType | null;
    stores: StoreType[];
    image: string;
  };
};

function mapReview(row: ReviewWithProduct): ReviewEntity {
  return {
    id: row.id,
    productId: row.productId,
    userId: row.userId,
    authorName: row.authorName,
    rating: row.rating,
    title: row.title,
    comment: row.comment,
    status: row.status as ReviewStatus,
    isFeatured: row.isFeatured,
    ...(row.product
      ? {
          product: {
            id: row.product.id,
            name: row.product.name,
            ...(row.product.slug !== undefined ? { slug: row.product.slug } : {}),
            store: primaryStoreFromRow(row.product.stores, row.product.store),
            image: row.product.image,
          },
        }
      : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class ReviewRepository implements IReviewRepository {
  async findApprovedByProduct(productId: string): Promise<ReviewEntity[]> {
    const rows = await prisma.review.findMany({
      where: { productId, status: PrismaReviewStatus.APPROVED },
      orderBy: [{ isFeatured: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map(mapReview);
  }

  async findFeatured(
    limit: number,
    store?: StoreSlug,
  ): Promise<ReviewEntity[]> {
    const rows = await prisma.review.findMany({
      where: {
        status: PrismaReviewStatus.APPROVED,
        isFeatured: true,
        ...(store ? { product: { stores: { has: toPrismaStore(store) } } } : {}),
      },
      include: {
        product: {
          select: {
            id: true,
            name: true,
            slug: true,
            store: true,
            stores: true,
            image: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return rows.map(mapReview);
  }

  async findById(id: string): Promise<ReviewEntity | null> {
    const row = await prisma.review.findUnique({ where: { id } });
    return row ? mapReview(row) : null;
  }

  async findAdminMany(
    filter: AdminReviewFilter,
  ): Promise<PaginatedResult<ReviewEntity>> {
    const where: Prisma.ReviewWhereInput = {
      ...(filter.status
        ? { status: filter.status as PrismaReviewStatus }
        : {}),
      ...(filter.productId ? { productId: filter.productId } : {}),
      ...(filter.store
        ? { product: { stores: { has: toPrismaStore(filter.store) } } }
        : {}),
    };

    const skip = (filter.page - 1) * filter.limit;
    const [rows, total] = await Promise.all([
      prisma.review.findMany({
        where,
        include: {
          product: {
            select: {
              id: true,
              name: true,
              store: true,
              stores: true,
              image: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: filter.limit,
      }),
      prisma.review.count({ where }),
    ]);

    return {
      items: rows.map(mapReview),
      meta: {
        page: filter.page,
        limit: filter.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / filter.limit)),
      },
    };
  }

  async hasReceived(userId: string, productId: string): Promise<boolean> {
    const n = await prisma.orderItem.count({
      where: { productId, order: { userId, orderStatus: 'DELIVERED' } },
    });
    return n > 0;
  }

  async existsByUser(userId: string, productId: string): Promise<boolean> {
    return (await prisma.review.count({ where: { userId, productId } })) > 0;
  }

  async create(data: CreateReviewData): Promise<ReviewEntity> {
    const row = await prisma.review.create({
      data: {
        productId: data.productId,
        userId: data.userId,
        authorName: data.authorName,
        rating: data.rating,
        title: data.title ?? null,
        comment: data.comment,
        status: PrismaReviewStatus.PENDING,
      },
    });
    return mapReview(row);
  }

  async update(
    id: string,
    data: { status?: ReviewStatus; isFeatured?: boolean },
    tx?: PrismaTransactionClient,
  ): Promise<ReviewEntity> {
    const client = tx ?? prisma;
    const row = await client.review.update({
      where: { id },
      data: {
        ...(data.status !== undefined
          ? { status: data.status as PrismaReviewStatus }
          : {}),
        ...(data.isFeatured !== undefined
          ? { isFeatured: data.isFeatured }
          : {}),
      },
    });
    return mapReview(row);
  }

  async delete(id: string, tx?: PrismaTransactionClient): Promise<void> {
    const client = tx ?? prisma;
    await client.review.delete({ where: { id } });
  }

  async syncProductRating(
    productId: string,
    tx: PrismaTransactionClient,
  ): Promise<void> {
    const agg = await tx.review.aggregate({
      where: { productId, status: PrismaReviewStatus.APPROVED },
      _avg: { rating: true },
      _count: { rating: true },
    });

    await tx.product.update({
      where: { id: productId },
      data: {
        rating: agg._avg.rating ? Number(agg._avg.rating.toFixed(1)) : 0,
        ratingCount: agg._count.rating || 0,
      },
    });
  }
}

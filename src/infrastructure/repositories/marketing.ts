import {
  Banner,
  FlashSale,
  LimitedDeal,
  Prisma,
  ProductStatus as PrismaProductStatus,
} from '@prisma/client';

import type {
  CreateBannerData,
  CreateFlashSaleData,
  CreateLimitedDealData,
  IMarketingRepository,
  UpdateBannerData,
  UpdateFlashSaleData,
  UpdateLimitedDealData,
} from '../../domain/repositories/IMarketingRepository';
import type { ProductEntity, ProductStatus, StoreSlug } from '../../domain/types/catalog';
import type {
  BannerEntity,
  FlashSaleEntity,
  FlashSaleWithProducts,
  LimitedDealEntity,
} from '../../domain/types/marketing';
import {
  fromPrismaStore,
  resolveStoresFromRow,
  toPrismaStore,
} from '../../utils/store';
import { prisma } from '../prisma';

function mapBanner(row: Banner): BannerEntity {
  return {
    id: row.id,
    store: fromPrismaStore(row.store),
    title: row.title,
    subtitle: row.subtitle,
    ctaText: row.ctaText,
    ctaUrl: row.ctaUrl,
    desktopImage: row.desktopImage,
    mobileImage: row.mobileImage,
    sortOrder: row.sortOrder,
    isActive: row.isActive,
    schedule: row.schedule,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapFlashSale(row: FlashSale): FlashSaleEntity {
  return {
    id: row.id,
    store: fromPrismaStore(row.store),
    name: row.name,
    discountPercent: row.discountPercent,
    productIds: row.productIds,
    startTime: row.startTime,
    endTime: row.endTime,
    isActive: row.isActive,
    itemsSold: row.itemsSold,
    totalSalesRevenue: row.totalSalesRevenue,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapDeal(
  row: LimitedDeal & {
    product?: {
      id: string;
      name: string;
      slug?: string;
      image: string;
      price?: Prisma.Decimal;
      stock?: number;
      categoryId?: string;
    };
  },
): LimitedDealEntity {
  return {
    id: row.id,
    store: fromPrismaStore(row.store),
    productId: row.productId,
    ...(row.product
      ? {
          product: {
            id: row.product.id,
            name: row.product.name,
            ...(row.product.slug !== undefined
              ? { slug: row.product.slug }
              : {}),
            image: row.product.image,
            ...(row.product.price !== undefined
              ? { price: Number(row.product.price) }
              : {}),
            ...(row.product.stock !== undefined
              ? { stock: row.product.stock }
              : {}),
            ...(row.product.categoryId !== undefined
              ? { categoryId: row.product.categoryId }
              : {}),
          },
        }
      : {}),
    dealPrice: Number(row.dealPrice),
    originalPrice: Number(row.originalPrice),
    endTime: row.endTime,
    isActive: row.isActive,
    stockClaimed: row.stockClaimed,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class MarketingRepository implements IMarketingRepository {
  // --- BANNERS ---
  async findActiveBanners(now: Date, store?: StoreSlug): Promise<BannerEntity[]> {
    const rows = await prisma.banner.findMany({
      where: {
        isActive: true,
        ...(store ? { store: toPrismaStore(store) } : {}),
        AND: [
          { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
          { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
        ],
      },
      orderBy: { sortOrder: 'asc' },
    });
    return rows.map(mapBanner);
  }

  async findAllBanners(
    store?: StoreSlug,
    isActive?: boolean,
  ): Promise<BannerEntity[]> {
    const rows = await prisma.banner.findMany({
      where: {
        ...(store ? { store: toPrismaStore(store) } : {}),
        ...(isActive !== undefined ? { isActive } : {}),
      },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
    });
    return rows.map(mapBanner);
  }

  async findBannerById(id: string): Promise<BannerEntity | null> {
    const row = await prisma.banner.findUnique({ where: { id } });
    return row ? mapBanner(row) : null;
  }

  async createBanner(data: CreateBannerData): Promise<BannerEntity> {
    const row = await prisma.banner.create({
      data: {
        store: toPrismaStore(data.store),
        title: data.title,
        subtitle: data.subtitle ?? null,
        ctaText: data.ctaText ?? null,
        ctaUrl: data.ctaUrl ?? null,
        desktopImage: data.desktopImage,
        mobileImage: data.mobileImage ?? null,
        sortOrder: data.sortOrder ?? 0,
        isActive: data.isActive ?? true,
        schedule: data.schedule ?? null,
        startsAt: data.startsAt ?? null,
        endsAt: data.endsAt ?? null,
      },
    });
    return mapBanner(row);
  }

  async updateBanner(id: string, data: UpdateBannerData): Promise<BannerEntity> {
    const updateData: Prisma.BannerUpdateInput = {};
    if (data.store !== undefined) updateData.store = toPrismaStore(data.store);
    if (data.title !== undefined) updateData.title = data.title;
    if (data.subtitle !== undefined) updateData.subtitle = data.subtitle;
    if (data.ctaText !== undefined) updateData.ctaText = data.ctaText;
    if (data.ctaUrl !== undefined) updateData.ctaUrl = data.ctaUrl;
    if (data.desktopImage !== undefined) updateData.desktopImage = data.desktopImage;
    if (data.mobileImage !== undefined) updateData.mobileImage = data.mobileImage;
    if (data.sortOrder !== undefined) updateData.sortOrder = data.sortOrder;
    if (data.isActive !== undefined) updateData.isActive = data.isActive;
    if (data.schedule !== undefined) updateData.schedule = data.schedule;
    if (data.startsAt !== undefined) updateData.startsAt = data.startsAt;
    if (data.endsAt !== undefined) updateData.endsAt = data.endsAt;

    const row = await prisma.banner.update({ where: { id }, data: updateData });
    return mapBanner(row);
  }

  async deleteBanner(id: string): Promise<void> {
    await prisma.banner.delete({ where: { id } });
  }

  // --- FLASH SALES ---
  async findActiveFlashSales(
    now: Date,
    store?: StoreSlug,
  ): Promise<FlashSaleWithProducts[]> {
    const sales = await prisma.flashSale.findMany({
      where: {
        isActive: true,
        ...(store ? { store: toPrismaStore(store) } : {}),
        startTime: { lte: now },
        endTime: { gte: now },
      },
      orderBy: { startTime: 'desc' },
    });

    const allProductIds = Array.from(
      new Set(sales.flatMap((s) => s.productIds)),
    );
    const productRows =
      allProductIds.length > 0
        ? await prisma.product.findMany({
            where: {
              id: { in: allProductIds },
              status: PrismaProductStatus.Active,
            },
          })
        : [];

    const productMap = new Map<string, ProductEntity>(
      productRows.map((p) => {
        const stores = resolveStoresFromRow(p.stores, p.store);
        return [
          p.id,
          {
            id: p.id,
            store: stores[0] ?? null,
            stores,
            categoryId: p.categoryId,
            subcategoryId: p.subcategoryId,
            subcategory: p.subcategory,
            // Flash-sale cards only need the main category.
            placements: stores.map((store) => ({
              store,
              categoryId: p.categoryId,
              subcategoryId: p.subcategoryId,
              subcategory: p.subcategory,
            })),
            name: p.name,
            slug: p.slug,
            sku: p.sku,
            price: Number(p.price),
            oldPrice: p.oldPrice !== null ? Number(p.oldPrice) : null,
            discount: p.discount,
            stock: p.stock,
            status: p.status as ProductStatus,
            isFeatured: p.isFeatured,
            isBestseller: p.isBestseller,
            isNewArrival: p.isNewArrival,
            tag: p.tag,
            image: p.image,
            gallery: p.gallery,
            description: p.description,
            specs: (p.specs as Record<string, string> | null) ?? null,
            sizes: p.sizes,
            colors: p.colors,
            weight: p.weight,
            dimensions: (p.dimensions as ProductEntity['dimensions']) ?? null,
            shippingWeightGrams: p.shippingWeightGrams ?? null,
            packageLengthCm: p.packageLengthCm == null ? null : Number(p.packageLengthCm),
            packageWidthCm: p.packageWidthCm == null ? null : Number(p.packageWidthCm),
            packageHeightCm: p.packageHeightCm == null ? null : Number(p.packageHeightCm),
            seoTitle: p.seoTitle,
            seoDescription: p.seoDescription,
            rating: p.rating,
            ratingCount: p.ratingCount,
            createdAt: p.createdAt,
            updatedAt: p.updatedAt,
          },
        ];
      }),
    );

    return sales.map((s) => ({
      ...mapFlashSale(s),
      products: s.productIds
        .map((pid) => productMap.get(pid))
        .filter((p): p is ProductEntity => p !== undefined),
    }));
  }

  async findAllFlashSales(
    store?: StoreSlug,
    isActive?: boolean,
  ): Promise<FlashSaleEntity[]> {
    const rows = await prisma.flashSale.findMany({
      where: {
        ...(store ? { store: toPrismaStore(store) } : {}),
        ...(isActive !== undefined ? { isActive } : {}),
      },
      orderBy: { startTime: 'desc' },
    });
    return rows.map(mapFlashSale);
  }

  async findFlashSaleById(id: string): Promise<FlashSaleEntity | null> {
    const row = await prisma.flashSale.findUnique({ where: { id } });
    return row ? mapFlashSale(row) : null;
  }

  async createFlashSale(data: CreateFlashSaleData): Promise<FlashSaleEntity> {
    const row = await prisma.flashSale.create({
      data: {
        store: toPrismaStore(data.store),
        name: data.name,
        discountPercent: data.discountPercent,
        productIds: data.productIds ?? [],
        startTime: data.startTime,
        endTime: data.endTime,
        isActive: data.isActive ?? true,
      },
    });
    return mapFlashSale(row);
  }

  async updateFlashSale(
    id: string,
    data: UpdateFlashSaleData,
  ): Promise<FlashSaleEntity> {
    const updateData: Prisma.FlashSaleUpdateInput = {};
    if (data.store !== undefined) updateData.store = toPrismaStore(data.store);
    if (data.name !== undefined) updateData.name = data.name;
    if (data.discountPercent !== undefined) {
      updateData.discountPercent = data.discountPercent;
    }
    if (data.productIds !== undefined) updateData.productIds = data.productIds;
    if (data.startTime !== undefined) updateData.startTime = data.startTime;
    if (data.endTime !== undefined) updateData.endTime = data.endTime;
    if (data.isActive !== undefined) updateData.isActive = data.isActive;

    const row = await prisma.flashSale.update({ where: { id }, data: updateData });
    return mapFlashSale(row);
  }

  async deleteFlashSale(id: string): Promise<void> {
    await prisma.flashSale.delete({ where: { id } });
  }

  // --- LIMITED DEALS ---
  async findActiveDeals(
    now: Date,
    store?: StoreSlug,
  ): Promise<LimitedDealEntity[]> {
    const rows = await prisma.limitedDeal.findMany({
      where: {
        isActive: true,
        ...(store ? { store: toPrismaStore(store) } : {}),
        endTime: { gte: now },
      },
      include: {
        product: {
          select: {
            id: true,
            name: true,
            slug: true,
            image: true,
            stock: true,
            categoryId: true,
          },
        },
      },
      orderBy: { endTime: 'asc' },
    });
    return rows.map(mapDeal);
  }

  async findAllDeals(
    store?: StoreSlug,
    isActive?: boolean,
  ): Promise<LimitedDealEntity[]> {
    const rows = await prisma.limitedDeal.findMany({
      where: {
        ...(store ? { store: toPrismaStore(store) } : {}),
        ...(isActive !== undefined ? { isActive } : {}),
      },
      include: {
        product: {
          select: {
            id: true,
            name: true,
            image: true,
            price: true,
          },
        },
      },
      orderBy: { endTime: 'asc' },
    });
    return rows.map(mapDeal);
  }

  async findDealById(id: string): Promise<LimitedDealEntity | null> {
    const row = await prisma.limitedDeal.findUnique({
      where: { id },
      include: {
        product: {
          select: { id: true, name: true, image: true, price: true },
        },
      },
    });
    return row ? mapDeal(row) : null;
  }

  async createDeal(data: CreateLimitedDealData): Promise<LimitedDealEntity> {
    const row = await prisma.limitedDeal.create({
      data: {
        store: toPrismaStore(data.store),
        productId: data.productId,
        dealPrice: data.dealPrice,
        originalPrice: data.originalPrice,
        endTime: data.endTime,
        isActive: data.isActive ?? true,
        stockClaimed: data.stockClaimed ?? 0,
      },
      include: {
        product: {
          select: { id: true, name: true, image: true, price: true },
        },
      },
    });
    return mapDeal(row);
  }

  async updateDeal(
    id: string,
    data: UpdateLimitedDealData,
  ): Promise<LimitedDealEntity> {
    const updateData: Prisma.LimitedDealUpdateInput = {};
    if (data.store !== undefined) updateData.store = toPrismaStore(data.store);
    if (data.productId !== undefined) {
      updateData.product = { connect: { id: data.productId } };
    }
    if (data.dealPrice !== undefined) updateData.dealPrice = data.dealPrice;
    if (data.originalPrice !== undefined) {
      updateData.originalPrice = data.originalPrice;
    }
    if (data.endTime !== undefined) updateData.endTime = data.endTime;
    if (data.isActive !== undefined) updateData.isActive = data.isActive;
    if (data.stockClaimed !== undefined) {
      updateData.stockClaimed = data.stockClaimed;
    }

    const row = await prisma.limitedDeal.update({
      where: { id },
      data: updateData,
      include: {
        product: {
          select: { id: true, name: true, image: true, price: true },
        },
      },
    });
    return mapDeal(row);
  }

  async deleteDeal(id: string): Promise<void> {
    await prisma.limitedDeal.delete({ where: { id } });
  }
}

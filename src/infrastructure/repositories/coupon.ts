import { Coupon, CouponType as PrismaCouponType, Prisma } from '@prisma/client';

import type {
  CouponFilter,
  CreateCouponData,
  ICouponRepository,
  UpdateCouponData,
} from '../../domain/repositories/ICouponRepository';
import type { CouponEntity, CouponType } from '../../domain/types/marketing';
import { fromPrismaStore, toPrismaStore } from '../../utils/store';
import { prisma } from '../prisma';

function mapCoupon(row: Coupon): CouponEntity {
  return {
    id: row.id,
    code: row.code,
    store: row.store ? fromPrismaStore(row.store) : null,
    type: row.type as CouponType,
    value: Number(row.value),
    minOrder: Number(row.minOrder),
    maxDiscount: row.maxDiscount !== null ? Number(row.maxDiscount) : null,
    usageLimit: row.usageLimit,
    usedCount: row.usedCount,
    expiryDate: row.expiryDate,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class CouponRepository implements ICouponRepository {
  async findMany(filter: CouponFilter): Promise<CouponEntity[]> {
    const where: Prisma.CouponWhereInput = {};
    if (filter.store) where.store = toPrismaStore(filter.store);
    if (filter.isActive !== undefined) where.isActive = filter.isActive;
    if (filter.search) {
      where.code = { contains: filter.search.trim(), mode: 'insensitive' };
    }

    const rows = await prisma.coupon.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapCoupon);
  }

  async findById(id: string): Promise<CouponEntity | null> {
    const row = await prisma.coupon.findUnique({ where: { id } });
    return row ? mapCoupon(row) : null;
  }

  async findByCode(code: string): Promise<CouponEntity | null> {
    const row = await prisma.coupon.findUnique({
      where: { code: code.trim().toUpperCase() },
    });
    return row ? mapCoupon(row) : null;
  }

  async create(data: CreateCouponData): Promise<CouponEntity> {
    const row = await prisma.coupon.create({
      data: {
        code: data.code.trim().toUpperCase(),
        store: data.store ? toPrismaStore(data.store) : null,
        type: data.type as PrismaCouponType,
        value: data.value,
        minOrder: data.minOrder ?? 0,
        maxDiscount: data.maxDiscount ?? null,
        usageLimit: data.usageLimit ?? null,
        expiryDate: data.expiryDate,
        isActive: data.isActive ?? true,
      },
    });
    return mapCoupon(row);
  }

  async update(id: string, data: UpdateCouponData): Promise<CouponEntity> {
    const updateData: Prisma.CouponUpdateInput = {};
    if (data.code !== undefined) updateData.code = data.code.trim().toUpperCase();
    if (data.store !== undefined) {
      updateData.store = data.store ? toPrismaStore(data.store) : null;
    }
    if (data.type !== undefined) updateData.type = data.type as PrismaCouponType;
    if (data.value !== undefined) updateData.value = data.value;
    if (data.minOrder !== undefined) updateData.minOrder = data.minOrder;
    if (data.maxDiscount !== undefined) updateData.maxDiscount = data.maxDiscount;
    if (data.usageLimit !== undefined) updateData.usageLimit = data.usageLimit;
    if (data.expiryDate !== undefined) updateData.expiryDate = data.expiryDate;
    if (data.isActive !== undefined) updateData.isActive = data.isActive;

    const row = await prisma.coupon.update({ where: { id }, data: updateData });
    return mapCoupon(row);
  }

  async delete(id: string): Promise<void> {
    await prisma.coupon.delete({ where: { id } });
  }
}

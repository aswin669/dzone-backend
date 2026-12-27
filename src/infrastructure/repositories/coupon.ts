import { Coupon, CouponType as PrismaCouponType, Prisma } from '@prisma/client';

import type {
  CouponFilter,
  CreateCouponData,
  CreateCouponRedemptionData,
  ICouponRepository,
  UpdateCouponData,
} from '../../domain/repositories/ICouponRepository';
import type { CouponEntity, CouponType } from '../../domain/types/marketing';
import { fromPrismaStore, toPrismaStore } from '../../utils/store';
import type { PrismaTransactionClient } from '../../utils/transaction';
import { prisma } from '../prisma';

function mapCoupon(row: Coupon): CouponEntity {
  return {
    id: row.id,
    code: row.code,
    store: row.store ? fromPrismaStore(row.store) : null,
    influencerId: row.influencerId,
    type: row.type as CouponType,
    value: Number(row.value),
    minOrder: Number(row.minOrder),
    maxDiscount: row.maxDiscount !== null ? Number(row.maxDiscount) : null,
    usageLimit: row.usageLimit,
    perCustomerLimit: row.perCustomerLimit,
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
    // A coupon with no store works on this one too.
    if (filter.store) {
      where.OR = [{ store: toPrismaStore(filter.store) }, { store: null }];
    }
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

  async findByCode(
    code: string,
    tx?: PrismaTransactionClient,
  ): Promise<CouponEntity | null> {
    const client = tx ?? prisma;
    const row = await client.coupon.findUnique({
      where: { code: code.trim().toUpperCase() },
    });
    return row ? mapCoupon(row) : null;
  }

  async consumeUsage(id: string, tx: PrismaTransactionClient): Promise<boolean> {
    // Single conditional UPDATE: two concurrent checkouts cannot both take the
    // last use, because the second one re-evaluates the WHERE after the first
    // commits and matches zero rows.
    const count = await tx.$executeRaw`
      UPDATE "coupons"
      SET "usedCount" = "usedCount" + 1, "updatedAt" = NOW()
      WHERE "id" = ${id}
        AND "isActive" = true
        AND ("usageLimit" IS NULL OR "usedCount" < "usageLimit")`;
    return count > 0;
  }

  async countCustomerUses(
    couponId: string,
    customer: { userId: string | null; email: string | null },
    tx?: PrismaTransactionClient,
  ): Promise<number> {
    const who: Prisma.CouponRedemptionWhereInput[] = [];
    if (customer.userId) who.push({ userId: customer.userId });
    if (customer.email) who.push({ email: { equals: customer.email, mode: 'insensitive' } });
    if (who.length === 0) return 0;
    const rows = await (tx ?? prisma).couponRedemption.findMany({
      where: { couponId, OR: who, order: { orderStatus: { not: 'CANCELLED' } } },
      distinct: ['checkoutId'],
      select: { checkoutId: true },
    });
    return rows.length;
  }

  async createRedemption(
    data: CreateCouponRedemptionData,
    tx: PrismaTransactionClient,
  ): Promise<void> {
    await tx.couponRedemption.create({
      data: {
        couponId: data.couponId,
        orderId: data.orderId,
        checkoutId: data.checkoutId,
        userId: data.userId,
        email: data.email,
        discount: data.discount,
      },
    });
  }

  async releaseRedemption(orderId: string, tx: PrismaTransactionClient): Promise<void> {
    const redemption = await tx.couponRedemption.findUnique({ where: { orderId } });
    if (!redemption) return;
    await tx.couponRedemption.delete({ where: { orderId } });
    const others = await tx.couponRedemption.count({
      where: { couponId: redemption.couponId, checkoutId: redemption.checkoutId },
    });
    if (others === 0) {
      await tx.$executeRaw`
        UPDATE "coupons"
        SET "usedCount" = GREATEST("usedCount" - 1, 0), "updatedAt" = NOW()
        WHERE "id" = ${redemption.couponId}`;
    }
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
        perCustomerLimit: data.perCustomerLimit === undefined ? 1 : data.perCustomerLimit,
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
    if (data.perCustomerLimit !== undefined) updateData.perCustomerLimit = data.perCustomerLimit;
    if (data.expiryDate !== undefined) updateData.expiryDate = data.expiryDate;
    if (data.isActive !== undefined) updateData.isActive = data.isActive;

    const row = await prisma.coupon.update({ where: { id }, data: updateData });
    return mapCoupon(row);
  }

  async delete(id: string): Promise<void> {
    await prisma.coupon.delete({ where: { id } });
  }
}

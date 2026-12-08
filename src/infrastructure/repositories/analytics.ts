import { OrderStatus as PrismaOrderStatus, Prisma, UserRole } from '@prisma/client';

import type { IAnalyticsRepository } from '../../domain/repositories/IAnalyticsRepository';
import type { StoreSlug } from '../../domain/types/catalog';
import type {
  AnalyticsOverview,
  DailyRevenuePoint,
} from '../../domain/types/extras';
import type {
  OrderEntity,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  ShippingAddress,
  TrackingStage,
} from '../../domain/types/order';
import { fromPrismaStore, toPrismaStore } from '../../utils/store';
import { prisma } from '../prisma';

export class AnalyticsRepository implements IAnalyticsRepository {
  async getOverview(
    days: number,
    store?: StoreSlug,
  ): Promise<AnalyticsOverview> {
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const storeFilter = store ? { store: toPrismaStore(store) } : {};

    const orderWhere: Prisma.OrderWhereInput = {
      ...storeFilter,
      createdAt: { gte: since },
      orderStatus: { not: PrismaOrderStatus.CANCELLED },
    };

    const [
      revenueAgg,
      ordersCount,
      customersCount,
      lowStockCount,
      recentOrders,
    ] = await Promise.all([
      prisma.order.aggregate({
        where: orderWhere,
        _sum: { total: true },
        _avg: { total: true },
      }),
      prisma.order.count({ where: orderWhere }),
      prisma.user.count({ where: { role: UserRole.USER } }),
      prisma.product.count({
        where: {
          ...storeFilter,
          stock: { lte: 5 },
        },
      }),
      prisma.order.findMany({
        where: orderWhere,
        select: { total: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    const dailyMap = new Map<string, DailyRevenuePoint>();
    for (const o of recentOrders) {
      const date = o.createdAt.toISOString().slice(0, 10);
      const existing = dailyMap.get(date) ?? { date, revenue: 0, orders: 0 };
      existing.revenue = Number((existing.revenue + Number(o.total)).toFixed(2));
      existing.orders += 1;
      dailyMap.set(date, existing);
    }

    return {
      totalRevenue: revenueAgg._sum.total ? Number(revenueAgg._sum.total) : 0,
      avgOrderValue: revenueAgg._avg.total
        ? Math.round(Number(revenueAgg._avg.total))
        : 0,
      ordersCount,
      customersCount,
      lowStockCount,
      dailyRevenue: Array.from(dailyMap.values()),
    };
  }

  async findOrdersForExport(
    store?: StoreSlug,
    orderStatus?: OrderStatus,
  ): Promise<OrderEntity[]> {
    const rows = await prisma.order.findMany({
      where: {
        ...(store ? { store: toPrismaStore(store) } : {}),
        ...(orderStatus
          ? { orderStatus: orderStatus as PrismaOrderStatus }
          : {}),
      },
      include: { items: true },
      orderBy: { createdAt: 'desc' },
    });

    return rows.map((row) => ({
      id: row.id,
      checkoutId: row.checkoutId,
      orderNumber: row.orderNumber,
      store: fromPrismaStore(row.store),
      userId: row.userId,
      customerName: row.customerName,
      customerEmail: row.customerEmail,
      customerPhone: row.customerPhone,
      shippingAddress: row.shippingAddress as unknown as ShippingAddress,
      subtotal: Number(row.subtotal),
      discount: Number(row.discount),
      couponCode: row.couponCode,
      shippingFee: Number(row.shippingFee),
      total: Number(row.total),
      paymentMethod: row.paymentMethod as PaymentMethod,
      paymentStatus: row.paymentStatus as PaymentStatus,
      orderStatus: row.orderStatus as OrderStatus,
      courier: row.courier,
      awb: row.awb,
      currentStage: row.currentStage,
      trackingStages: (row.trackingStages as TrackingStage[] | null) ?? null,
      cancelReason: row.cancelReason,
      cancelledAt: row.cancelledAt,
      items: row.items.map((item) => ({
        id: item.id,
        orderId: item.orderId,
        productId: item.productId,
        name: item.name,
        size: item.size,
        color: item.color,
        price: Number(item.price),
        qty: item.qty,
        image: item.image,
      })),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));
  }
}

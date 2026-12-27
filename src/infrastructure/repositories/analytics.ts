import {
  OrderStatus as PrismaOrderStatus,
  PaymentStatus as PrismaPaymentStatus,
  Prisma,
  UserRole,
} from '@prisma/client';

import type {
  IAnalyticsRepository,
  OrderExportFilter,
} from '../../domain/repositories/IAnalyticsRepository';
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
import type {
  AdminDashboardAnalytics,
  DashboardCategoryBreakdown,
  DashboardDailySale,
  DashboardMonthlyRevenue,
  DashboardStorefrontRevenue,
  DashboardTopProduct,
} from '../../domain/types/visitor';
import { fromPrismaStore, toPrismaStore } from '../../utils/store';
import { prisma } from '../prisma';

/** The shop's days are Indian days: read with the UTC methods, this gives India's date. */
const indiaTime = (d: Date) => new Date(d.getTime() + 330 * 60 * 1000);

/** Refunds that have been paid out; one still being decided or refused changes nothing. */
const completedRefunds = {
  where: { status: 'PROCESSED' },
  select: { amount: true },
} satisfies Prisma.Order$refundsArgs;

/** What an order brought in: its total less the money given back. */
const netTotal = (o: { total: Prisma.Decimal; refunds: { amount: Prisma.Decimal }[] }) =>
  o.refunds.reduce((left, r) => left - Number(r.amount), Number(o.total));

export class AnalyticsRepository implements IAnalyticsRepository {
  async getOverview(
    days: number,
    store?: StoreSlug,
  ): Promise<AnalyticsOverview> {
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const storeFilter = store ? { store: toPrismaStore(store) } : {};
    // Products are multi-store: match on the stores[] array, not legacy `store`.
    const productStoreFilter = store
      ? { stores: { has: toPrismaStore(store) } }
      : {};

    const orderWhere: Prisma.OrderWhereInput = {
      ...storeFilter,
      createdAt: { gte: since },
      orderStatus: { notIn: [PrismaOrderStatus.CANCELLED, PrismaOrderStatus.PENDING] },
    };

    const [
      ordersCount,
      customersCount,
      lowStockCount,
      recentOrders,
    ] = await Promise.all([
      prisma.order.count({ where: orderWhere }),
      prisma.user.count({ where: { role: UserRole.USER } }),
      prisma.product.count({
        where: {
          ...productStoreFilter,
          stock: { lte: 5 },
        },
      }),
      prisma.order.findMany({
        where: orderWhere,
        select: { total: true, createdAt: true, refunds: completedRefunds },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    const dailyMap = new Map<string, DailyRevenuePoint>();
    for (const o of recentOrders) {
      const date = indiaTime(o.createdAt).toISOString().slice(0, 10);
      const existing = dailyMap.get(date) ?? { date, revenue: 0, orders: 0 };
      existing.revenue = Number((existing.revenue + netTotal(o)).toFixed(2));
      existing.orders += 1;
      dailyMap.set(date, existing);
    }

    const totalRevenue = recentOrders.reduce((sum, o) => sum + netTotal(o), 0);
    return {
      totalRevenue: Number(totalRevenue.toFixed(2)),
      avgOrderValue: recentOrders.length
        ? Math.round(totalRevenue / recentOrders.length)
        : 0,
      ordersCount,
      customersCount,
      lowStockCount,
      dailyRevenue: Array.from(dailyMap.values()),
    };
  }

  async getDashboard(
    days: number,
    store?: StoreSlug,
  ): Promise<AdminDashboardAnalytics> {
    const now = Date.now();
    const since = new Date(now - days * 24 * 60 * 60 * 1000);
    const prevSince = new Date(now - days * 2 * 24 * 60 * 60 * 1000);
    const storeFilter = store ? { store: toPrismaStore(store) } : {};
    // Products are multi-store: match on the stores[] array, not legacy `store`.
    const productStoreFilter = store
      ? { stores: { has: toPrismaStore(store) } }
      : {};

    const [
      currentOrders,
      prevOrders,
      totalCustomers,
      lowStockCount,
      orderItems,
    ] = await Promise.all([
      prisma.order.findMany({
        where: { ...storeFilter, createdAt: { gte: since } },
        select: {
          total: true,
          orderStatus: true,
          store: true,
          createdAt: true,
          refunds: completedRefunds,
        },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.order.findMany({
        where: {
          ...storeFilter,
          createdAt: { gte: prevSince, lt: since },
          orderStatus: { notIn: [PrismaOrderStatus.CANCELLED, PrismaOrderStatus.PENDING] },
        },
        select: { total: true, refunds: completedRefunds },
      }),
      prisma.user.count({ where: { role: UserRole.USER } }),
      prisma.product.count({
        where: { ...productStoreFilter, stock: { lte: 5 } },
      }),
      prisma.orderItem.findMany({
        where: {
          order: {
            ...storeFilter,
            createdAt: { gte: since },
            orderStatus: { notIn: [PrismaOrderStatus.CANCELLED, PrismaOrderStatus.PENDING] },
          },
        },
        include: {
          product: {
            select: {
              id: true,
              name: true,
              image: true,
              stock: true,
              category: { select: { id: true, name: true } },
            },
          },
        },
      }),
    ]);

    let totalRevenue = 0;
    let validOrders = 0;
    let pendingOrders = 0;
    let deliveredOrders = 0;

    const dailyMap = new Map<string, DashboardDailySale>();
    const monthlyMap = new Map<string, DashboardMonthlyRevenue>();
    const storefrontMap = new Map<
      StoreSlug,
      { store: StoreSlug; revenue: number; orders: number }
    >();
    const monthNames = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];

    for (const o of currentOrders) {
      // Cancelled orders, and orders still awaiting online payment, are not sales.
      if (o.orderStatus === PrismaOrderStatus.CANCELLED || o.orderStatus === PrismaOrderStatus.PENDING) continue;
      const amt = netTotal(o);
      totalRevenue += amt;
      validOrders += 1;
      if (
        o.orderStatus === PrismaOrderStatus.CONFIRMED ||
        o.orderStatus === PrismaOrderStatus.PROCESSING
      ) {
        pendingOrders += 1;
      } else if (o.orderStatus === PrismaOrderStatus.DELIVERED) {
        deliveredOrders += 1;
      }

      const isoDay = indiaTime(o.createdAt).toISOString().slice(0, 10);
      const dayLabel = `${isoDay.slice(8, 10)} ${monthNames[indiaTime(o.createdAt).getUTCMonth()]}`;
      const dEntry = dailyMap.get(isoDay) ?? {
        label: dayLabel,
        date: isoDay,
        revenue: 0,
        orders: 0,
      };
      dEntry.revenue = Number((dEntry.revenue + amt).toFixed(2));
      dEntry.orders += 1;
      dailyMap.set(isoDay, dEntry);

      const isoMonth = indiaTime(o.createdAt).toISOString().slice(0, 7);
      const mEntry = monthlyMap.get(isoMonth) ?? {
        label: monthNames[indiaTime(o.createdAt).getUTCMonth()],
        month: isoMonth,
        revenue: 0,
        orders: 0,
      };
      mEntry.revenue = Number((mEntry.revenue + amt).toFixed(2));
      mEntry.orders += 1;
      monthlyMap.set(isoMonth, mEntry);

      const orderStore = fromPrismaStore(o.store);
      const sEntry = storefrontMap.get(orderStore) ?? {
        store: orderStore,
        revenue: 0,
        orders: 0,
      };
      sEntry.revenue = Number((sEntry.revenue + amt).toFixed(2));
      sEntry.orders += 1;
      storefrontMap.set(orderStore, sEntry);
    }

    const prevRevenue = prevOrders.reduce((sum, o) => sum + netTotal(o), 0);
    const revenueGrowthPercent =
      prevRevenue > 0
        ? Number((((totalRevenue - prevRevenue) / prevRevenue) * 100).toFixed(1))
        : totalRevenue > 0
          ? 100
          : 0;

    const productMap = new Map<string, DashboardTopProduct>();
    const categoryMap = new Map<
      string,
      { categoryId: string; name: string; revenue: number }
    >();

    for (const item of orderItems) {
      const lineRev = Number(item.price) * item.qty;
      const pEntry = productMap.get(item.productId) ?? {
        productId: item.productId,
        name: item.product.name,
        image: item.product.image,
        unitsSold: 0,
        revenue: 0,
        stock: item.product.stock,
      };
      pEntry.unitsSold += item.qty;
      pEntry.revenue = Number((pEntry.revenue + lineRev).toFixed(2));
      productMap.set(item.productId, pEntry);

      const cat = item.product.category;
      const cEntry = categoryMap.get(cat.id) ?? {
        categoryId: cat.id,
        name: cat.name,
        revenue: 0,
      };
      cEntry.revenue = Number((cEntry.revenue + lineRev).toFixed(2));
      categoryMap.set(cat.id, cEntry);
    }

    const topProducts = Array.from(productMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 10);

    const catTotalRev = Array.from(categoryMap.values()).reduce(
      (sum, c) => sum + c.revenue,
      0,
    );
    const categoryBreakdown: DashboardCategoryBreakdown[] = Array.from(
      categoryMap.values(),
    )
      .sort((a, b) => b.revenue - a.revenue)
      .map((c) => ({
        ...c,
        percent:
          catTotalRev > 0 ? Math.round((c.revenue / catTotalRev) * 100) : 0,
      }));

    const revenueByStorefront: DashboardStorefrontRevenue[] = Array.from(
      storefrontMap.values(),
    )
      .sort((a, b) => b.revenue - a.revenue)
      .map((s) => ({
        ...s,
        percent:
          totalRevenue > 0 ? Math.round((s.revenue / totalRevenue) * 100) : 0,
      }));

    return {
      kpis: {
        totalRevenue: Number(totalRevenue.toFixed(2)),
        revenueGrowthPercent,
        totalOrders: validOrders,
        pendingOrders,
        deliveredOrders,
        averageOrderValue:
          validOrders > 0 ? Math.round(totalRevenue / validOrders) : 0,
        totalCustomers,
        lowStockCount,
      },
      dailySales: Array.from(dailyMap.values()),
      monthlyRevenue: Array.from(monthlyMap.values()),
      topProducts,
      categoryBreakdown,
      revenueByStorefront,
    };
  }

  async findOrdersForExport(filter: OrderExportFilter): Promise<OrderEntity[]> {
    const createdAt: Prisma.DateTimeFilter = {};
    if (filter.from) createdAt.gte = new Date(`${filter.from}T00:00:00.000Z`);
    if (filter.to) {
      // inclusive: everything before the start of the next day
      const end = new Date(`${filter.to}T00:00:00.000Z`);
      end.setUTCDate(end.getUTCDate() + 1);
      createdAt.lt = end;
    }
    const rows = await prisma.order.findMany({
      where: {
        ...(filter.store ? { store: toPrismaStore(filter.store) } : {}),
        ...(filter.orderStatus
          ? { orderStatus: filter.orderStatus as PrismaOrderStatus }
          : {}),
        ...(filter.paymentStatus
          ? { paymentStatus: filter.paymentStatus as PrismaPaymentStatus }
          : {}),
        ...(filter.from || filter.to ? { createdAt } : {}),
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
      trackingUrl: row.trackingUrl ?? null,
      currentStage: row.currentStage,
      trackingStages: (row.trackingStages as TrackingStage[] | null) ?? null,
      cancelReason: row.cancelReason,
      cancelledAt: row.cancelledAt,
      invoiceNumber: row.invoiceNumber,
      invoicedAt: row.invoicedAt,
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

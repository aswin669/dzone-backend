import {
  Order,
  OrderEventActor as PrismaOrderEventActor,
  OrderItem,
  OrderStatus as PrismaOrderStatus,
  PaymentMethod as PrismaPaymentMethod,
  PaymentStatus as PrismaPaymentStatus,
  Prisma,
} from '@prisma/client';

import type {
  AdminOrderFilter,
  CreateOrderData,
  CreateOrderStatusEventData,
  IOrderRepository,
  UpdateOrderTrackingData,
} from '../../domain/repositories/IOrderRepository';
import type { PaginatedResult, StoreSlug } from '../../domain/types/catalog';
import type {
  AdminOrderDetail,
  OrderEntity,
  OrderEventActor,
  OrderItemEntity,
  OrderStatus,
  OrderTrackingInfo,
  PaymentMethod,
  PaymentStatus,
  ShippingAddress,
  TrackingStage,
} from '../../domain/types/order';
import { fromPrismaStore, toPrismaStore } from '../../utils/store';
import type { PrismaTransactionClient } from '../../utils/transaction';
import { prisma } from '../prisma';

type OrderWithItems = Order & {
  items: OrderItem[];
};

function mapOrderItem(row: OrderItem): OrderItemEntity {
  return {
    id: row.id,
    orderId: row.orderId,
    productId: row.productId,
    name: row.name,
    size: row.size,
    color: row.color,
    price: Number(row.price),
    qty: row.qty,
    image: row.image,
  };
}

function mapOrder(row: OrderWithItems): OrderEntity {
  return {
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
    items: row.items.map(mapOrderItem),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class OrderRepository implements IOrderRepository {
  async create(
    data: CreateOrderData,
    tx?: PrismaTransactionClient,
  ): Promise<OrderEntity> {
    const client = tx ?? prisma;
    const row = await client.order.create({
      data: {
        checkoutId: data.checkoutId,
        orderNumber: data.orderNumber,
        store: toPrismaStore(data.store),
        userId: data.userId,
        customerName: data.customerName,
        customerEmail: data.customerEmail,
        customerPhone: data.customerPhone,
        shippingAddress: data.shippingAddress as unknown as Prisma.InputJsonValue,
        subtotal: data.subtotal,
        discount: data.discount,
        couponCode: data.couponCode,
        couponId: data.couponId,
        shippingFee: data.shippingFee,
        total: data.total,
        paymentMethod: data.paymentMethod as PrismaPaymentMethod,
        paymentStatus: data.paymentStatus as PrismaPaymentStatus,
        orderStatus: data.orderStatus as PrismaOrderStatus,
        items: {
          create: data.items.map((item) => ({
            productId: item.productId,
            name: item.name,
            size: item.size,
            color: item.color,
            price: item.price,
            qty: item.qty,
            image: item.image,
          })),
        },
      },
      include: { items: true },
    });
    return mapOrder(row);
  }

  async findByUser(userId: string, store?: StoreSlug): Promise<OrderEntity[]> {
    const rows = await prisma.order.findMany({
      where: {
        userId,
        ...(store ? { store: toPrismaStore(store) } : {}),
      },
      include: { items: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapOrder);
  }

  async addStatusEvent(
    data: CreateOrderStatusEventData,
    tx?: PrismaTransactionClient,
  ): Promise<void> {
    const client = tx ?? prisma;
    await client.orderStatusEvent.create({
      data: {
        orderId: data.orderId,
        fromStatus: data.fromStatus as PrismaOrderStatus | null,
        toStatus: data.toStatus as PrismaOrderStatus,
        actor: data.actor as PrismaOrderEventActor,
        adminUserId: data.adminUserId ?? null,
        note: data.note ?? null,
      },
    });
  }

  async findById(
    id: string,
    tx?: PrismaTransactionClient,
  ): Promise<OrderEntity | null> {
    const client = tx ?? prisma;
    const row = await client.order.findUnique({
      where: { id },
      include: { items: true },
    });
    return row ? mapOrder(row) : null;
  }

  async findByIdAndUser(
    id: string,
    userId: string,
  ): Promise<OrderEntity | null> {
    const row = await prisma.order.findFirst({
      where: { id, userId },
      include: { items: true },
    });
    return row ? mapOrder(row) : null;
  }

  async findByOrderNumber(
    orderNumber: string,
  ): Promise<OrderTrackingInfo | null> {
    const row = await prisma.order.findUnique({
      where: { orderNumber: orderNumber.trim().toUpperCase() },
      select: {
        id: true,
        orderNumber: true,
        store: true,
        orderStatus: true,
        paymentStatus: true,
        courier: true,
        awb: true,
        currentStage: true,
        trackingStages: true,
        cancelledAt: true,
        createdAt: true,
        items: {
          select: {
            id: true,
            name: true,
            size: true,
            color: true,
            price: true,
            qty: true,
            image: true,
          },
        },
      },
    });
    if (!row) return null;

    return {
      id: row.id,
      orderNumber: row.orderNumber,
      store: fromPrismaStore(row.store),
      orderStatus: row.orderStatus as OrderStatus,
      paymentStatus: row.paymentStatus as PaymentStatus,
      courier: row.courier,
      awb: row.awb,
      currentStage: row.currentStage,
      trackingStages: (row.trackingStages as TrackingStage[] | null) ?? null,
      cancelledAt: row.cancelledAt,
      createdAt: row.createdAt,
      items: row.items.map((item) => ({
        ...item,
        price: Number(item.price),
      })),
    };
  }

  async findAdminDetailById(id: string): Promise<AdminOrderDetail | null> {
    const row = await prisma.order.findUnique({
      where: { id },
      include: {
        items: true,
        user: { select: { id: true, name: true, email: true, phone: true } },
        statusHistory: {
          orderBy: { createdAt: 'asc' },
          include: { adminUser: { select: { name: true } } },
        },
      },
    });
    if (!row) return null;

    return {
      ...mapOrder(row),
      user: row.user,
      statusHistory: row.statusHistory.map((e) => ({
        id: e.id,
        fromStatus: (e.fromStatus as OrderStatus | null) ?? null,
        toStatus: e.toStatus as OrderStatus,
        actor: e.actor as OrderEventActor,
        adminUserId: e.adminUserId,
        adminName: e.adminUser?.name ?? null,
        note: e.note,
        createdAt: e.createdAt,
      })),
    };
  }

  async findAdminMany(
    filter: AdminOrderFilter,
  ): Promise<PaginatedResult<OrderEntity>> {
    const where: Prisma.OrderWhereInput = {};
    if (filter.store) where.store = toPrismaStore(filter.store);
    if (filter.orderStatus) {
      where.orderStatus = filter.orderStatus as PrismaOrderStatus;
    }
    if (filter.paymentStatus) {
      where.paymentStatus = filter.paymentStatus as PrismaPaymentStatus;
    }
    if (filter.search) {
      where.OR = [
        { orderNumber: { contains: filter.search, mode: 'insensitive' } },
        { checkoutId: { contains: filter.search, mode: 'insensitive' } },
        { customerName: { contains: filter.search, mode: 'insensitive' } },
        { customerEmail: { contains: filter.search, mode: 'insensitive' } },
      ];
    }

    const skip = (filter.page - 1) * filter.limit;
    const [rows, total] = await Promise.all([
      prisma.order.findMany({
        where,
        skip,
        take: filter.limit,
        orderBy: { createdAt: 'desc' },
        include: { items: true },
      }),
      prisma.order.count({ where }),
    ]);

    return {
      items: rows.map(mapOrder),
      meta: {
        page: filter.page,
        limit: filter.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / filter.limit)),
      },
    };
  }

  async updateStatus(
    id: string,
    data: UpdateOrderTrackingData,
    tx?: PrismaTransactionClient,
  ): Promise<OrderEntity> {
    const client = tx ?? prisma;
    const row = await client.order.update({
      where: { id },
      data: {
        ...(data.orderStatus !== undefined
          ? { orderStatus: data.orderStatus as PrismaOrderStatus }
          : {}),
        ...(data.paymentStatus !== undefined
          ? { paymentStatus: data.paymentStatus as PrismaPaymentStatus }
          : {}),
        ...(data.courier !== undefined ? { courier: data.courier } : {}),
        ...(data.awb !== undefined ? { awb: data.awb } : {}),
        ...(data.currentStage !== undefined
          ? { currentStage: data.currentStage }
          : {}),
        ...(data.trackingStages !== undefined
          ? {
              trackingStages:
                data.trackingStages === null
                  ? Prisma.JsonNull
                  : (data.trackingStages as unknown as Prisma.InputJsonValue),
            }
          : {}),
      },
      include: { items: true },
    });
    return mapOrder(row);
  }

  async cancelOrder(
    id: string,
    data: {
      paymentStatus: PaymentStatus;
      cancelReason: string;
      cancelledAt: Date;
    },
    tx: PrismaTransactionClient,
  ): Promise<OrderEntity | null> {
    // Conditional update takes the row lock; a concurrent second cancel
    // re-checks the predicate after the first commits and matches nothing.
    const { count } = await tx.order.updateMany({
      where: { id, orderStatus: { not: PrismaOrderStatus.CANCELLED } },
      data: {
        orderStatus: PrismaOrderStatus.CANCELLED,
        paymentStatus: data.paymentStatus as PrismaPaymentStatus,
        cancelReason: data.cancelReason,
        cancelledAt: data.cancelledAt,
      },
    });
    if (count === 0) return null;

    const row = await tx.order.findUniqueOrThrow({
      where: { id },
      include: { items: true },
    });
    return mapOrder(row);
  }
}

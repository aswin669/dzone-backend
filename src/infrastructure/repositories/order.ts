import {
  Order,
  OrderItem,
  OrderStatus as PrismaOrderStatus,
  PaymentMethod as PrismaPaymentMethod,
  PaymentStatus as PrismaPaymentStatus,
  Prisma,
} from '@prisma/client';

import type {
  AdminOrderFilter,
  CreateOrderData,
  IOrderRepository,
  UpdateOrderTrackingData,
} from '../../domain/repositories/IOrderRepository';
import type { PaginatedResult, StoreSlug } from '../../domain/types/catalog';
import type {
  AdminOrderDetail,
  OrderEntity,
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

  async findById(id: string): Promise<OrderEntity | null> {
    const row = await prisma.order.findUnique({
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
      },
    });
    if (!row) return null;

    return {
      ...mapOrder(row),
      user: row.user,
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
  ): Promise<OrderEntity> {
    const row = await prisma.order.update({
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
  ): Promise<OrderEntity> {
    const row = await tx.order.update({
      where: { id },
      data: {
        orderStatus: PrismaOrderStatus.CANCELLED,
        paymentStatus: data.paymentStatus as PrismaPaymentStatus,
        cancelReason: data.cancelReason,
        cancelledAt: data.cancelledAt,
      },
      include: { items: true },
    });
    return mapOrder(row);
  }
}

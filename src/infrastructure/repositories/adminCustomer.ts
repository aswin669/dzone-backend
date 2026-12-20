import { CustomerStatus as PrismaCustomerStatus, Prisma, UserRole } from '@prisma/client';

import type {
  AdminCustomerFilter,
  IAdminCustomerRepository,
  UpdateAdminCustomerData,
} from '../../domain/repositories/IAdminCustomerRepository';
import type { PaginatedResult } from '../../domain/types/catalog';
import type {
  AdminCustomerDetail,
  AdminCustomerSummary,
  CustomerStatus,
  UpdatedAdminCustomer,
} from '../../domain/types/customer';
import type {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  ShippingAddress,
  TrackingStage,
} from '../../domain/types/order';
import { fromPrismaStore, toPrismaStore } from '../../utils/store';
import { prisma } from '../prisma';

export class AdminCustomerRepository implements IAdminCustomerRepository {
  async findMany(
    filter: AdminCustomerFilter,
  ): Promise<PaginatedResult<AdminCustomerSummary>> {
    const where: Prisma.UserWhereInput = {
      role: UserRole.USER,
      ...(filter.status
        ? { status: filter.status as PrismaCustomerStatus }
        : {}),
      ...(filter.store
        ? { orders: { some: { store: toPrismaStore(filter.store) } } }
        : {}),
      ...(filter.search
        ? {
            OR: [
              { name: { contains: filter.search, mode: 'insensitive' } },
              { email: { contains: filter.search, mode: 'insensitive' } },
              { phone: { contains: filter.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const skip = (filter.page - 1) * filter.limit;
    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          avatar: true,
          status: true,
          tag: true,
          createdAt: true,
          addresses: {
            where: { isDefault: true },
            take: 1,
            select: { city: true, state: true },
          },
          orders: {
            where: {
              ...(filter.store ? { store: toPrismaStore(filter.store) } : {}),
              // Cancelled and still-unpaid online orders are not spending.
              orderStatus: { notIn: ['CANCELLED', 'PENDING'] },
            },
            select: { total: true, createdAt: true },
            orderBy: { createdAt: 'desc' },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: filter.limit,
      }),
      prisma.user.count({ where }),
    ]);

    const items: AdminCustomerSummary[] = users.map(
      ({ orders, addresses, ...u }) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        phone: u.phone,
        avatar: u.avatar,
        status: u.status as CustomerStatus,
        tag: u.tag,
        city: addresses[0]?.city ?? null,
        state: addresses[0]?.state ?? null,
        ordersCount: orders.length,
        totalSpent: Number(
          orders.reduce((sum, o) => sum + Number(o.total), 0).toFixed(2),
        ),
        isRepeat: orders.length > 1,
        lastOrderDate: orders[0]?.createdAt ?? null,
        createdAt: u.createdAt,
      }),
    );

    return {
      items,
      meta: {
        page: filter.page,
        limit: filter.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / filter.limit)),
      },
    };
  }

  async findById(id: string): Promise<AdminCustomerDetail | null> {
    const customer = await prisma.user.findFirst({
      where: { id, role: UserRole.USER },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        avatar: true,
        status: true,
        tag: true,
        notes: true,
        createdAt: true,
        addresses: {
          orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
        },
        orders: {
          include: { items: true },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!customer) return null;

    const validOrders = customer.orders.filter(
      (o) => o.orderStatus !== 'CANCELLED',
    );
    const defaultAddr = customer.addresses.find((a) => a.isDefault) ?? customer.addresses[0];

    return {
      id: customer.id,
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      avatar: customer.avatar,
      status: customer.status as CustomerStatus,
      tag: customer.tag,
      notes: customer.notes,
      city: defaultAddr?.city ?? null,
      state: defaultAddr?.state ?? null,
      ordersCount: validOrders.length,
      totalSpent: Number(
        validOrders.reduce((sum, o) => sum + Number(o.total), 0).toFixed(2),
      ),
      isRepeat: validOrders.length > 1,
      lastOrderDate: validOrders[0]?.createdAt ?? null,
      createdAt: customer.createdAt,
      addresses: customer.addresses,
      orders: customer.orders.map((o) => ({
        id: o.id,
        checkoutId: o.checkoutId,
        orderNumber: o.orderNumber,
        store: fromPrismaStore(o.store),
        userId: o.userId,
        customerName: o.customerName,
        customerEmail: o.customerEmail,
        customerPhone: o.customerPhone,
        shippingAddress: o.shippingAddress as unknown as ShippingAddress,
        subtotal: Number(o.subtotal),
        discount: Number(o.discount),
        couponCode: o.couponCode,
        shippingFee: Number(o.shippingFee),
        total: Number(o.total),
        paymentMethod: o.paymentMethod as PaymentMethod,
        paymentStatus: o.paymentStatus as PaymentStatus,
        orderStatus: o.orderStatus as OrderStatus,
        courier: o.courier,
        awb: o.awb,
        trackingUrl: o.trackingUrl,
        currentStage: o.currentStage,
        trackingStages: (o.trackingStages as TrackingStage[] | null) ?? null,
        cancelReason: o.cancelReason,
        cancelledAt: o.cancelledAt,
        invoiceNumber: o.invoiceNumber,
        invoicedAt: o.invoicedAt,
        items: o.items.map((item) => ({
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
        createdAt: o.createdAt,
        updatedAt: o.updatedAt,
      })),
    };
  }

  async update(
    id: string,
    data: UpdateAdminCustomerData,
  ): Promise<UpdatedAdminCustomer> {
    const updated = await prisma.user.update({
      where: { id },
      data: {
        ...(data.status !== undefined
          ? { status: data.status as PrismaCustomerStatus }
          : {}),
        ...(data.tag !== undefined ? { tag: data.tag } : {}),
        ...(data.notes !== undefined ? { notes: data.notes } : {}),
      },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        status: true,
        tag: true,
        notes: true,
        updatedAt: true,
      },
    });

    return {
      ...updated,
      status: updated.status as CustomerStatus,
    };
  }
}

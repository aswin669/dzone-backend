import { Prisma, UserRole } from '@prisma/client';

import type {
  AuditLogFilter,
  CreateNotificationData,
  IAuditAndOperationsRepository,
  LoginHistoryFilter,
  RecordAuditLogData,
  RecordLoginAttemptData,
} from '../../domain/repositories/IAuditRepository';
import type {
  AdminAuditLogEntity,
  AdminLoginHistoryEntity,
  AdminNotificationEntity,
  AdminNotificationsResult,
  AdminSearchResults,
  LoginAttemptStatus,
  NotificationType,
} from '../../domain/types/audit';
import type { PaginatedResult, StoreSlug } from '../../domain/types/catalog';
import {
  fromPrismaStore,
  resolveStoresFromRow,
  toPrismaStore,
} from '../../utils/store';
import { prisma } from '../prisma';

export class AuditAndOperationsRepository
  implements IAuditAndOperationsRepository
{
  async recordAuditLog(data: RecordAuditLogData): Promise<void> {
    await prisma.adminAuditLog.create({
      data: {
        adminUserId: data.adminUserId ?? null,
        action: data.action,
        resource: data.resource,
        resourceId: data.resourceId ?? null,
        store: data.store ? toPrismaStore(data.store) : null,
        ipAddress: data.ipAddress ?? null,
        userAgent: data.userAgent ?? null,
        details: data.details
          ? (data.details as Prisma.InputJsonValue)
          : Prisma.JsonNull,
      },
    });
  }

  async findAuditLogs(
    filter: AuditLogFilter,
  ): Promise<PaginatedResult<AdminAuditLogEntity>> {
    const where: Prisma.AdminAuditLogWhereInput = {
      ...(filter.store ? { store: toPrismaStore(filter.store) } : {}),
      ...(filter.action ? { action: filter.action } : {}),
      ...(filter.adminUserId ? { adminUserId: filter.adminUserId } : {}),
    };

    const skip = (filter.page - 1) * filter.limit;
    const [rows, total] = await Promise.all([
      prisma.adminAuditLog.findMany({
        where,
        include: {
          adminUser: {
            select: {
              id: true,
              name: true,
              email: true,
              role: { select: { name: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: filter.limit,
      }),
      prisma.adminAuditLog.count({ where }),
    ]);

    return {
      items: rows.map((row) => ({
        id: row.id,
        createdAt: row.createdAt,
        action: row.action,
        resource: row.resource,
        resourceId: row.resourceId,
        store: row.store ? fromPrismaStore(row.store) : null,
        ipAddress: row.ipAddress,
        userAgent: row.userAgent,
        details: (row.details as Record<string, unknown> | null) ?? null,
        adminUser: row.adminUser
          ? {
              id: row.adminUser.id,
              name: row.adminUser.name,
              email: row.adminUser.email,
              role: row.adminUser.role.name,
            }
          : null,
      })),
      meta: {
        page: filter.page,
        limit: filter.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / filter.limit)),
      },
    };
  }

  async recordLoginAttempt(data: RecordLoginAttemptData): Promise<void> {
    await prisma.adminLoginHistory.create({
      data: {
        email: data.email,
        adminUserId: data.adminUserId ?? null,
        role: data.role ?? null,
        status: data.status,
        ipAddress: data.ipAddress ?? null,
        userAgent: data.userAgent ?? null,
        failureReason: data.failureReason ?? null,
      },
    });
  }

  async findLoginHistory(
    filter: LoginHistoryFilter,
  ): Promise<PaginatedResult<AdminLoginHistoryEntity>> {
    const where: Prisma.AdminLoginHistoryWhereInput = {
      ...(filter.adminUserId ? { adminUserId: filter.adminUserId } : {}),
      ...(filter.status ? { status: filter.status } : {}),
    };

    const skip = (filter.page - 1) * filter.limit;
    const [rows, total] = await Promise.all([
      prisma.adminLoginHistory.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: filter.limit,
      }),
      prisma.adminLoginHistory.count({ where }),
    ]);

    return {
      items: rows.map((row) => ({
        id: row.id,
        createdAt: row.createdAt,
        email: row.email,
        adminUserId: row.adminUserId,
        role: row.role,
        status: row.status as LoginAttemptStatus,
        ipAddress: row.ipAddress,
        userAgent: row.userAgent,
        failureReason: row.failureReason,
      })),
      meta: {
        page: filter.page,
        limit: filter.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / filter.limit)),
      },
    };
  }

  async createNotification(
    data: CreateNotificationData,
  ): Promise<AdminNotificationEntity> {
    const row = await prisma.adminNotification.create({
      data: {
        store: data.store ? toPrismaStore(data.store) : null,
        type: data.type,
        title: data.title,
        message: data.message,
        link: data.link ?? null,
      },
    });

    return {
      id: row.id,
      store: row.store ? fromPrismaStore(row.store) : null,
      type: row.type as NotificationType,
      title: row.title,
      message: row.message,
      link: row.link,
      isRead: row.isRead,
      createdAt: row.createdAt,
    };
  }

  async findNotifications(filter: {
    store?: StoreSlug;
    unreadOnly?: boolean;
    limit: number;
  }): Promise<AdminNotificationsResult> {
    const storeWhere: Prisma.AdminNotificationWhereInput = filter.store
      ? { OR: [{ store: toPrismaStore(filter.store) }, { store: null }] }
      : {};

    const where: Prisma.AdminNotificationWhereInput = {
      ...storeWhere,
      ...(filter.unreadOnly ? { isRead: false } : {}),
    };

    const [rows, unreadCount] = await Promise.all([
      prisma.adminNotification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: filter.limit,
      }),
      prisma.adminNotification.count({
        where: { ...storeWhere, isRead: false },
      }),
    ]);

    return {
      items: rows.map((row) => ({
        id: row.id,
        store: row.store ? fromPrismaStore(row.store) : null,
        type: row.type as NotificationType,
        title: row.title,
        message: row.message,
        link: row.link,
        isRead: row.isRead,
        createdAt: row.createdAt,
      })),
      unreadCount,
    };
  }

  async markNotificationRead(
    id: string,
  ): Promise<AdminNotificationEntity | null> {
    const existing = await prisma.adminNotification.findUnique({ where: { id } });
    if (!existing) return null;

    const row = await prisma.adminNotification.update({
      where: { id },
      data: { isRead: true },
    });

    return {
      id: row.id,
      store: row.store ? fromPrismaStore(row.store) : null,
      type: row.type as NotificationType,
      title: row.title,
      message: row.message,
      link: row.link,
      isRead: row.isRead,
      createdAt: row.createdAt,
    };
  }

  async markAllNotificationsRead(store?: StoreSlug): Promise<number> {
    const where: Prisma.AdminNotificationWhereInput = {
      isRead: false,
      ...(store
        ? { OR: [{ store: toPrismaStore(store) }, { store: null }] }
        : {}),
    };
    const res = await prisma.adminNotification.updateMany({
      where,
      data: { isRead: true },
    });
    return res.count;
  }

  async globalSearch(
    query: string,
    store?: StoreSlug,
    limit = 5,
  ): Promise<AdminSearchResults> {
    const q = query.trim();
    const productStoreFilter = store
      ? { stores: { has: toPrismaStore(store) } }
      : {};
    const orderStoreFilter = store ? { store: toPrismaStore(store) } : {};

    const [products, orders, customers, categories] = await Promise.all([
      prisma.product.findMany({
        where: {
          ...productStoreFilter,
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { sku: { contains: q, mode: 'insensitive' } },
            { slug: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: {
          id: true,
          name: true,
          sku: true,
          store: true,
          stores: true,
          price: true,
          image: true,
        },
        take: limit,
      }),
      prisma.order.findMany({
        where: {
          ...orderStoreFilter,
          OR: [
            { orderNumber: { contains: q, mode: 'insensitive' } },
            { checkoutId: { contains: q, mode: 'insensitive' } },
            { customerName: { contains: q, mode: 'insensitive' } },
            { customerEmail: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: {
          id: true,
          orderNumber: true,
          store: true,
          customerName: true,
          total: true,
          orderStatus: true,
        },
        take: limit,
      }),
      prisma.user.findMany({
        where: {
          role: UserRole.USER,
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { email: { contains: q, mode: 'insensitive' } },
            { phone: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: { id: true, name: true, email: true, phone: true },
        take: limit,
      }),
      prisma.category.findMany({
        where: {
          ...productStoreFilter,
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { slug: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: { id: true, name: true, slug: true, store: true, stores: true },
        take: limit,
      }),
    ]);

    return {
      products: products.map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        store: resolveStoresFromRow(p.stores, p.store)[0],
        price: Number(p.price),
        image: p.image,
      })),
      orders: orders.map((o) => ({
        ...o,
        store: fromPrismaStore(o.store),
        total: Number(o.total),
      })),
      customers,
      categories: categories.map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        store: resolveStoresFromRow(c.stores, c.store)[0],
      })),
    };
  }
}

import type { ReturnRequest, ReturnStatus } from '@prisma/client';

import type { IAuditAndOperationsRepository } from '../../../domain/repositories/IAuditRepository';
import type { IOrderRepository } from '../../../domain/repositories/IOrderRepository';
import type { StoreSlug } from '../../../domain/types/catalog';
import type { OrderEntity } from '../../../domain/types/order';
import { prisma } from '../../../infrastructure/prisma';
import type { OrderMailer } from '../../../services/email/OrderMailer';
import { BadRequestError, ConflictError, NotFoundError } from '../../../utils/errors';
import { fromPrismaStore, toPrismaStore } from '../../../utils/store';
import { runTransaction } from '../../../utils/transaction';

const DAY = 24 * 60 * 60 * 1000;

export interface ReturnInfo {
  id: string;
  orderId: string;
  reason: string;
  details: string | null;
  status: ReturnStatus;
  adminNote: string | null;
  decidedAt: Date | null;
  createdAt: Date;
}

export interface AdminReturn extends ReturnInfo {
  order: {
    orderNumber: string;
    store: StoreSlug;
    customerName: string;
    customerEmail: string;
    customerPhone: string;
    total: number;
    paymentStatus: string;
  };
}

/** What each decision may follow. */
const NEXT: Record<ReturnStatus, ReturnStatus[]> = {
  REQUESTED: ['APPROVED', 'REJECTED'],
  APPROVED: ['COMPLETED', 'REJECTED'],
  REJECTED: [],
  COMPLETED: [],
};

const map = (r: ReturnRequest): ReturnInfo => ({
  id: r.id,
  orderId: r.orderId,
  reason: r.reason,
  details: r.details,
  status: r.status,
  adminNote: r.adminNote,
  decidedAt: r.decidedAt,
  createdAt: r.createdAt,
});

/**
 * Customers' requests to send a delivered order back. Approving one does not
 * move money or stock: the admin does that with a refund on the order.
 */
export class ReturnService {
  constructor(
    private readonly deps: {
      orderRepo: IOrderRepository;
      auditRepo?: IAuditAndOperationsRepository;
      mailer?: Pick<OrderMailer, 'returnUpdate'>;
      /** Days after delivery in which a return can be asked for. */
      windowDays: number;
    },
  ) {}

  /** Adds each order's latest return request, and until when one can be made. */
  async withReturns(
    orders: OrderEntity[],
  ): Promise<Array<OrderEntity & { returnRequest: ReturnInfo | null; returnBy: Date | null }>> {
    const delivered = orders.filter((o) => o.orderStatus === 'DELIVERED').map((o) => o.id);
    if (delivered.length === 0) {
      return orders.map((o) => ({ ...o, returnRequest: null, returnBy: null }));
    }
    const [requests, dates] = await Promise.all([
      prisma.returnRequest.findMany({
        where: { orderId: { in: delivered } },
        orderBy: { createdAt: 'desc' },
      }),
      this.deliveredAt(delivered),
    ]);
    return orders.map((o) => {
      const request = requests.find((r) => r.orderId === o.id);
      const at = dates.get(o.id);
      const by = at ? new Date(at.getTime() + this.deps.windowDays * DAY) : null;
      return {
        ...o,
        returnRequest: request ? map(request) : null,
        returnBy: !request && by && by > new Date() ? by : null,
      };
    });
  }

  async request(
    userId: string,
    orderId: string,
    input: { reason: string; details?: string | null },
  ): Promise<ReturnInfo> {
    const order = await this.deps.orderRepo.findByIdAndUser(orderId, userId);
    if (!order) throw new NotFoundError('Order not found');

    const created = await runTransaction(async (tx) => {
      // Locked so that a double click makes one request.
      const current = await this.deps.orderRepo.lockById(orderId, tx);
      if (current?.orderStatus !== 'DELIVERED') {
        throw new BadRequestError('An order can be returned once it has been delivered');
      }
      const at = (await this.deliveredAt([orderId])).get(orderId);
      if (!at || at.getTime() + this.deps.windowDays * DAY < Date.now()) {
        throw new BadRequestError(
          `Returns can be asked for within ${this.deps.windowDays} days of delivery`,
        );
      }
      if ((await tx.returnRequest.count({ where: { orderId } })) > 0) {
        throw new ConflictError('A return was already requested for this order');
      }
      return tx.returnRequest.create({
        data: { orderId, userId, reason: input.reason, details: input.details || null },
      });
    });

    await this.deps.auditRepo
      ?.createNotification({
        store: order.store,
        type: 'ORDER',
        title: `Return requested for ${order.orderNumber}`,
        message: `${order.customerName}: ${input.reason}`,
        link: '/admin/returns',
      })
      .catch(() => {});
    await this.deps.mailer?.returnUpdate(orderId, 'REQUESTED', null);
    return map(created);
  }

  async listAdmin(filter: { store?: StoreSlug; status?: ReturnStatus }): Promise<AdminReturn[]> {
    const rows = await prisma.returnRequest.findMany({
      where: {
        ...(filter.status ? { status: filter.status } : {}),
        ...(filter.store ? { order: { store: toPrismaStore(filter.store) } } : {}),
      },
      include: { order: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return rows.map((r) => ({
      ...map(r),
      order: {
        orderNumber: r.order.orderNumber,
        store: fromPrismaStore(r.order.store),
        customerName: r.order.customerName,
        customerEmail: r.order.customerEmail,
        customerPhone: r.order.customerPhone,
        total: Number(r.order.total),
        paymentStatus: r.order.paymentStatus,
      },
    }));
  }

  async storeOf(id: string): Promise<StoreSlug | null> {
    const row = await prisma.returnRequest.findUnique({
      where: { id },
      select: { order: { select: { store: true } } },
    });
    return row ? fromPrismaStore(row.order.store) : null;
  }

  async decide(
    id: string,
    input: { status: 'APPROVED' | 'REJECTED' | 'COMPLETED'; note?: string | null },
    adminUserId: string | null,
  ): Promise<ReturnInfo> {
    const existing = await prisma.returnRequest.findUnique({ where: { id } });
    if (!existing) throw new NotFoundError('Return request not found');
    if (!NEXT[existing.status].includes(input.status)) {
      throw new ConflictError(`This return is already ${existing.status.toLowerCase()}`);
    }
    const { count } = await prisma.returnRequest.updateMany({
      where: { id, status: existing.status },
      data: {
        status: input.status,
        adminNote: input.note || existing.adminNote,
        decidedById: adminUserId,
        decidedAt: new Date(),
      },
    });
    if (count === 0) throw new ConflictError('Someone else just changed this return');
    await this.deps.mailer?.returnUpdate(existing.orderId, input.status, input.note || null);
    return map(await prisma.returnRequest.findUniqueOrThrow({ where: { id } }));
  }

  private async deliveredAt(orderIds: string[]): Promise<Map<string, Date>> {
    const events = await prisma.orderStatusEvent.findMany({
      where: { orderId: { in: orderIds }, toStatus: 'DELIVERED' },
      orderBy: { createdAt: 'asc' },
      select: { orderId: true, createdAt: true },
    });
    return new Map(events.map((e) => [e.orderId, e.createdAt]));
  }
}

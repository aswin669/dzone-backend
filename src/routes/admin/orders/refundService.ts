import type { IAuditAndOperationsRepository } from '../../../domain/repositories/IAuditRepository';
import type { IOrderRepository } from '../../../domain/repositories/IOrderRepository';
import type { IPaymentRepository } from '../../../domain/repositories/IPaymentRepository';
import type { IProductRepository } from '../../../domain/repositories/IProductRepository';
import type { IRefundRepository } from '../../../domain/repositories/IRefundRepository';
import type { IInventoryService } from '../../../domain/services/IInventoryService';
import type { IPaymentGateway } from '../../../domain/services/IPaymentGateway';
import type {
  OrderEntity,
  PaymentStatus,
  RefundEntity,
  RefundMethod,
  RefundRestockItem,
  RefundStatus,
} from '../../../domain/types/order';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  ServiceUnavailableError,
} from '../../../utils/errors';
import { type PrismaTransactionClient, runTransaction } from '../../../utils/transaction';
import { restockedQtyByItem, restockOrderItem } from '../../storefront/orders/restock';

const round2 = (n: number) => Number(n.toFixed(2));
const toPaise = (rupees: number) => Math.round(rupees * 100);

const REFUNDABLE_PAYMENT: PaymentStatus[] = ['PAID', 'PARTIALLY_REFUNDED'];

export interface CreateRefundInput {
  amount: number;
  reason: string;
  restockItems: RefundRestockItem[];
  note?: string | null;
}

export interface ProcessRefundInput {
  /** Default: GATEWAY when the order was paid online and the gateway is set up. */
  method?: RefundMethod;
  /** Bank/UPI transfer reference for a manual refund. */
  reference?: string | null;
  note?: string | null;
}

export interface RefundServiceDeps {
  orderRepo: IOrderRepository;
  refundRepo: IRefundRepository;
  paymentRepo: IPaymentRepository;
  productRepo: IProductRepository;
  inventoryService: IInventoryService;
  gateway: IPaymentGateway;
  auditRepo?: IAuditAndOperationsRepository;
  mailer?: { refunded(orderId: string, amount: number): Promise<void> };
  /** Reduces or reverses the order's affiliate commission. */
  affiliate?: {
    onRefundProcessed(orderId: string, processedTotal: number, tx: PrismaTransactionClient): Promise<void>;
  };
}

/**
 * Refunds on one order. The rules:
 * - only paid orders can be refunded, and the sum of all refunds that are not
 *   rejected never exceeds the order total;
 * - a refund can return stock for specific lines, never more units than were
 *   bought, and not on a cancelled order (cancelling already restocked it);
 * - processing happens once: a refund is claimed (PENDING -> PROCESSING)
 *   before the gateway is called, so two clicks cannot pay out twice;
 * - the order's payment status follows the processed total
 *   (PARTIALLY_REFUNDED, then REFUNDED).
 */
export class RefundService {
  constructor(private readonly deps: RefundServiceDeps) {}

  async createRefund(
    orderId: string,
    input: CreateRefundInput,
    actor: { adminUserId: string | null },
  ): Promise<RefundEntity> {
    return runTransaction(async (tx) => {
      const order = await this.deps.orderRepo.lockById(orderId, tx);
      if (!order) throw new NotFoundError('Order not found');

      if (!REFUNDABLE_PAYMENT.includes(order.paymentStatus)) {
        throw new ConflictError(
          `Only paid orders can be refunded (payment is ${order.paymentStatus})`,
        );
      }

      const refunds = await this.deps.refundRepo.findByOrder(orderId, tx);
      const refundable = round2(order.total - committedAmount(refunds));
      if (input.amount > refundable) {
        throw new BadRequestError(
          `Refund exceeds the refundable amount (${refundable.toFixed(2)})`,
          { refundableAmount: refundable },
        );
      }

      if (input.restockItems.length > 0) {
        this.assertRestockable(order, refunds, input.restockItems);
      }

      return this.deps.refundRepo.create(
        {
          orderId,
          amount: input.amount,
          reason: input.reason,
          restockItems: input.restockItems,
          note: input.note ?? null,
          requestedById: actor.adminUserId,
        },
        tx,
      );
    });
  }

  async processRefund(
    orderId: string,
    refundId: string,
    input: ProcessRefundInput,
    actor: { adminUserId: string | null },
  ): Promise<RefundEntity> {
    const refund = await this.loadPending(orderId, refundId);
    const order = await this.deps.orderRepo.findById(orderId);
    if (!order) throw new NotFoundError('Order not found');

    const payment = order.checkoutId
      ? await this.deps.paymentRepo.findPaidByCheckout(order.checkoutId)
      : null;
    const method: RefundMethod =
      input.method ??
      (payment?.gatewayPaymentId && this.deps.gateway.isConfigured()
        ? 'GATEWAY'
        : 'MANUAL');

    if (method === 'MANUAL') {
      return this.finalize(refund, 'PENDING', {
        method,
        reference: input.reference ?? null,
        note: input.note,
        adminUserId: actor.adminUserId,
      });
    }

    if (!payment?.gatewayPaymentId) {
      throw new BadRequestError(
        'This order was not paid through the payment gateway; record a manual refund instead',
      );
    }
    if (!this.deps.gateway.isConfigured()) {
      throw new ServiceUnavailableError('Online payments are not configured');
    }

    if (!(await this.deps.refundRepo.transition(refund.id, 'PENDING', 'PROCESSING'))) {
      throw new ConflictError('Refund is already being processed');
    }

    let gatewayRefundId: string;
    try {
      const result = await this.deps.gateway.refund({
        gatewayPaymentId: payment.gatewayPaymentId,
        amount: toPaise(refund.amount),
        notes: { refundId: refund.id, orderNumber: order.orderNumber },
      });
      gatewayRefundId = result.id;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'unknown error';
      await this.deps.refundRepo.releaseClaim(
        refund.id,
        `Gateway refund failed: ${message}`.slice(0, 500),
      );
      throw err;
    }

    return this.finalize(refund, 'PROCESSING', {
      method,
      gatewayRefundId,
      reference: input.reference ?? null,
      note: input.note,
      adminUserId: actor.adminUserId,
    });
  }

  async rejectRefund(
    orderId: string,
    refundId: string,
    note: string | null,
    actor: { adminUserId: string | null },
  ): Promise<RefundEntity> {
    await this.loadPending(orderId, refundId);
    const rejected = await this.deps.refundRepo.markRejected(refundId, {
      processedById: actor.adminUserId,
      note,
    });
    if (!rejected) throw new ConflictError('Refund is no longer pending');
    return rejected;
  }

  private async loadPending(orderId: string, refundId: string): Promise<RefundEntity> {
    const refund = await this.deps.refundRepo.findById(refundId);
    if (!refund || refund.orderId !== orderId) {
      throw new NotFoundError('Refund not found');
    }
    if (refund.status !== 'PENDING') {
      throw new ConflictError(`Refund is already ${refund.status.toLowerCase()}`);
    }
    return refund;
  }

  private assertRestockable(
    order: OrderEntity,
    refunds: RefundEntity[],
    lines: RefundRestockItem[],
  ): void {
    if (order.orderStatus === 'CANCELLED') {
      throw new BadRequestError(
        'This order is cancelled and its stock was already returned',
      );
    }
    const claimed = restockedQtyByItem(refunds, (r) => r.status !== 'REJECTED');
    for (const line of lines) {
      const item = order.items.find((i) => i.id === line.orderItemId);
      if (!item) {
        throw new BadRequestError(`Order line ${line.orderItemId} is not on this order`);
      }
      const remaining = item.qty - (claimed.get(item.id) ?? 0);
      if (line.qty > remaining) {
        throw new BadRequestError(
          `Cannot restock ${line.qty} of ${item.name}; ${remaining} left to return`,
        );
      }
    }
  }

  private async finalize(
    refund: RefundEntity,
    from: RefundStatus,
    opts: {
      method: RefundMethod;
      gatewayRefundId?: string;
      reference: string | null;
      note?: string | null;
      adminUserId: string | null;
    },
  ): Promise<RefundEntity> {
    const done = await runTransaction(async (tx) => {
      if (
        from === 'PENDING' &&
        !(await this.deps.refundRepo.transition(refund.id, 'PENDING', 'PROCESSING', tx))
      ) {
        throw new ConflictError('Refund is already being processed');
      }

      const order = await this.deps.orderRepo.lockById(refund.orderId, tx);
      if (!order) throw new NotFoundError('Order not found');

      // A cancelled order had all of its stock returned on cancellation.
      const restock = refund.restockItems.length > 0 && order.orderStatus !== 'CANCELLED';
      const notRestocked: string[] = [];
      if (restock) {
        for (const line of refund.restockItems) {
          const item = order.items.find((i) => i.id === line.orderItemId);
          if (!item) continue;
          const failed = await restockOrderItem(
            { productRepo: this.deps.productRepo, inventoryService: this.deps.inventoryService },
            item,
            line.qty,
            {
              reason: 'REFUND_RESTOCK',
              store: order.store,
              orderId: order.id,
              adminUserId: opts.adminUserId,
              note: `Refund ${refund.id}`,
            },
            tx,
          );
          if (failed) notRestocked.push(failed);
        }
      }

      const noteParts = [
        opts.note ?? refund.note,
        notRestocked.length
          ? `Not restocked (manual check needed): ${notRestocked.join(', ')}`
          : null,
      ].filter(Boolean);

      const processed = await this.deps.refundRepo.markProcessed(
        refund.id,
        {
          method: opts.method,
          processedById: opts.adminUserId,
          gatewayRefundId: opts.gatewayRefundId ?? null,
          reference: opts.reference,
          note: noteParts.length ? noteParts.join('. ') : null,
          restocked: restock,
        },
        tx,
      );

      const all = await this.deps.refundRepo.findByOrder(order.id, tx);
      const processedTotal = round2(
        all.filter((r) => r.status === 'PROCESSED').reduce((s, r) => s + r.amount, 0),
      );
      await this.deps.orderRepo.setPaymentStatus(
        order.id,
        REFUNDABLE_PAYMENT,
        processedTotal >= order.total ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
        tx,
      );
      if (this.deps.affiliate) {
        await this.deps.affiliate.onRefundProcessed(order.id, processedTotal, tx);
      }

      return processed;
    });
    await this.deps.mailer?.refunded(done.orderId, done.amount);
    return done;
  }
}

/** Money promised or paid back: every refund that was not rejected. */
export function committedAmount(refunds: Array<{ status: string; amount: number }>): number {
  return round2(
    refunds.filter((r) => r.status !== 'REJECTED').reduce((s, r) => s + r.amount, 0),
  );
}

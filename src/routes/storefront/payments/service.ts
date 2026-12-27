import type { IAuditAndOperationsRepository } from '../../../domain/repositories/IAuditRepository';
import type { IOrderRepository } from '../../../domain/repositories/IOrderRepository';
import type { IPaymentRepository } from '../../../domain/repositories/IPaymentRepository';
import type { IRefundRepository } from '../../../domain/repositories/IRefundRepository';
import type { IPaymentGateway } from '../../../domain/services/IPaymentGateway';
import type { OrderEntity, PaymentEntity } from '../../../domain/types/order';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  ServiceUnavailableError,
} from '../../../utils/errors';
import { runTransaction } from '../../../utils/transaction';

const round2 = (n: number) => Number(n.toFixed(2));
const toPaise = (rupees: number) => Math.round(rupees * 100);

export interface CheckoutPaymentSession {
  gateway: 'razorpay';
  keyId: string;
  gatewayOrderId: string;
  /** Paise. */
  amount: number;
  currency: string;
  checkoutId: string;
  prefill: { name: string; email: string; contact: string };
  orders: Array<{ id: string; orderNumber: string; store: string; total: number }>;
}

export interface PaymentResult {
  checkoutId: string;
  paid: boolean;
  orders: Array<{ id: string; orderNumber: string; paymentStatus: string }>;
}

type WebhookOutcome = { handled: boolean; event: string; detail?: string };

/** The part of a Razorpay webhook body this service reads. */
interface RazorpayWebhookBody {
  event?: string;
  payload?: {
    payment?: {
      entity?: {
        id?: string;
        order_id?: string;
        amount?: number;
        error_description?: string;
      };
    };
    refund?: {
      entity?: {
        id?: string;
        payment_id?: string;
        amount?: number;
        status?: string;
      };
    };
  };
}

export interface ReconcileResult {
  /** Gateway orders found paid without a webhook. */
  captured: number;
  /** Unpaid ONLINE orders cancelled after the payment window. */
  expired: number;
}

const MINUTE = 60_000;

export class PaymentService {
  constructor(
    private readonly deps: {
      orderRepo: IOrderRepository;
      paymentRepo: IPaymentRepository;
      refundRepo: IRefundRepository;
      gateway: IPaymentGateway;
      auditRepo?: IAuditAndOperationsRepository;
      mailer?: { order(orderId: string, kind: 'confirmed'): Promise<void> };
      /** Cancels an unpaid ONLINE order; supplied by OrderService. */
      orders?: { expireUnpaidOrder(orderId: string, reason: string): Promise<boolean> };
      /** Minutes an ONLINE order may stay unpaid before it is cancelled. */
      paymentWindowMinutes?: number;
    },
  ) {}

  publicConfig(): { razorpay: { enabled: boolean; keyId: string | null } } {
    return {
      razorpay: {
        enabled: this.deps.gateway.isConfigured(),
        keyId: this.deps.gateway.publicKey(),
      },
    };
  }

  /**
   * Opens (or reuses) a gateway order for everything still unpaid in a
   * checkout. One checkout can span several storefront orders; the customer
   * pays once for all of them.
   */
  async startCheckoutPayment(checkoutId: string): Promise<CheckoutPaymentSession> {
    if (!this.deps.gateway.isConfigured()) {
      throw new ServiceUnavailableError('Online payments are not configured');
    }

    const orders = await this.deps.orderRepo.findByCheckout(checkoutId);
    if (orders.length === 0) throw new NotFoundError('Checkout not found');

    const unpaid = orders.filter(
      (o) =>
        o.paymentMethod === 'ONLINE' &&
        o.paymentStatus === 'PENDING' &&
        o.orderStatus !== 'CANCELLED',
    );
    if (unpaid.length === 0) {
      throw new ConflictError('There is nothing left to pay for this checkout');
    }
    // Retrying is allowed until the payment window ends; after that the
    // order is being cancelled and its stock released.
    const windowMin = this.deps.paymentWindowMinutes ?? 60;
    const payable =
      windowMin > 0 ? unpaid.filter((o) => o.createdAt.getTime() + windowMin * MINUTE > Date.now()) : unpaid;
    if (payable.length === 0) {
      throw new ConflictError('The time to pay for this order has ended. Please place the order again.');
    }

    const amount = round2(payable.reduce((sum, o) => sum + o.total, 0));
    let payment = await this.deps.paymentRepo.findOpen(checkoutId, amount);
    if (!payment) {
      const gatewayOrder = await this.deps.gateway.createOrder({
        amount: toPaise(amount),
        currency: 'INR',
        receipt: checkoutId,
        notes: { checkoutId },
      });
      payment = await this.deps.paymentRepo.createOrReuse({
        checkoutId,
        gateway: this.deps.gateway.name,
        gatewayOrderId: gatewayOrder.id,
        amount,
        currency: gatewayOrder.currency || 'INR',
      });
    }

    const first = payable[0];
    return {
      gateway: 'razorpay',
      keyId: this.deps.gateway.publicKey()!,
      gatewayOrderId: payment.gatewayOrderId,
      amount: toPaise(payment.amount),
      currency: payment.currency,
      checkoutId,
      prefill: {
        name: first.customerName,
        email: first.customerEmail,
        contact: first.customerPhone,
      },
      orders: payable.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        store: o.store,
        total: o.total,
      })),
    };
  }

  /** Called by the storefront with what the checkout widget returned. */
  async verifyCheckoutPayment(input: {
    gatewayOrderId: string;
    gatewayPaymentId: string;
    signature: string;
  }): Promise<PaymentResult> {
    if (!this.deps.gateway.isConfigured()) {
      throw new ServiceUnavailableError('Online payments are not configured');
    }
    if (
      !this.deps.gateway.verifyPaymentSignature(
        input.gatewayOrderId,
        input.gatewayPaymentId,
        input.signature,
      )
    ) {
      throw new BadRequestError('Payment verification failed');
    }

    const payment = await this.deps.paymentRepo.findByGatewayOrderId(input.gatewayOrderId);
    if (!payment) throw new NotFoundError('Payment not found');

    await this.capture(payment, input.gatewayPaymentId);
    return this.result(payment.checkoutId);
  }

  /**
   * Server-to-server confirmation. This is what makes payment reliable: the
   * customer may close the tab before the storefront calls verify.
   */
  async handleWebhook(rawBody: Buffer, signature: string | undefined): Promise<WebhookOutcome> {
    if (!signature || !this.deps.gateway.verifyWebhookSignature(rawBody, signature)) {
      throw new BadRequestError('Invalid webhook signature');
    }

    let body: RazorpayWebhookBody;
    try {
      body = JSON.parse(rawBody.toString('utf8')) as RazorpayWebhookBody;
    } catch {
      throw new BadRequestError('Invalid webhook body');
    }
    const event = body.event ?? 'unknown';
    if (event === 'refund.processed' || event === 'refund.failed') {
      return this.handleRefundEvent(event, body);
    }
    const entity = body.payload?.payment?.entity;
    if (!entity?.order_id || !entity.id) {
      return { handled: false, event };
    }

    const payment = await this.deps.paymentRepo.findByGatewayOrderId(entity.order_id);
    if (!payment) return { handled: false, event, detail: 'unknown gateway order' };

    if (event === 'payment.captured' || event === 'order.paid') {
      if (typeof entity.amount === 'number' && entity.amount !== toPaise(payment.amount)) {
        await this.deps.paymentRepo.recordFailure(
          payment.gatewayOrderId,
          `Amount mismatch: gateway reported ${entity.amount} paise`,
        );
        await this.notify(payment, 'Payment amount mismatch', `Gateway order ${payment.gatewayOrderId} reported ${entity.amount} paise; expected ${toPaise(payment.amount)}. Check it in the gateway dashboard.`);
        return { handled: false, event, detail: 'amount mismatch' };
      }
      await this.capture(payment, entity.id);
      return { handled: true, event };
    }

    if (event === 'payment.failed') {
      await this.deps.paymentRepo.recordFailure(
        payment.gatewayOrderId,
        entity.error_description || 'Payment failed',
      );
      return { handled: true, event };
    }

    return { handled: false, event };
  }

  private async handleRefundEvent(
    event: 'refund.processed' | 'refund.failed',
    body: RazorpayWebhookBody,
  ): Promise<WebhookOutcome> {
    const refundId = body.payload?.refund?.entity?.id;
    if (!refundId) return { handled: false, event };
    const status = event === 'refund.processed' ? 'processed' : 'failed';
    const result = await this.deps.refundRepo.recordGatewayStatus(refundId, status);
    if (!result) return { handled: false, event, detail: 'unknown refund' };

    if (status === 'failed' && result.changed) {
      const order = await this.deps.orderRepo.findById(result.refund.orderId);
      if (this.deps.auditRepo && order) {
        await this.deps.auditRepo
          .createNotification({
            store: order.store,
            type: 'ORDER',
            title: `Refund failed for ${order.orderNumber}`,
            message: `Razorpay could not complete refund ${refundId} of ${result.refund.amount}. The customer has not been paid back; refund them another way and note the reference.`,
            link: `/admin/orders/${order.id}`,
          })
          .catch(() => {});
      }
    }
    return { handled: true, event };
  }

  /**
   * Safety net for missed webhooks and abandoned payments:
   * 1. asks the gateway about recent unpaid gateway orders and captures any
   *    that were paid;
   * 2. cancels ONLINE orders unpaid after the payment window, checking the
   *    gateway first so a late payment is never thrown away.
   * Does nothing while the gateway is not configured.
   */
  async reconcile(now: Date = new Date()): Promise<ReconcileResult> {
    const result: ReconcileResult = { captured: 0, expired: 0 };
    if (!this.deps.gateway.isConfigured()) return result;

    const windowMin = this.deps.paymentWindowMinutes ?? 60;
    const recent = await this.deps.paymentRepo.findUnpaidCreatedBetween(
      new Date(now.getTime() - (windowMin + 24 * 60) * MINUTE),
      new Date(now.getTime() - 2 * MINUTE),
      100,
    );
    for (const payment of recent) {
      if (await this.captureIfPaid(payment)) result.captured += 1;
    }

    if (!this.deps.orders || windowMin <= 0) return result;
    const expired = await this.deps.orderRepo.findExpiredUnpaidOnline(
      new Date(now.getTime() - windowMin * MINUTE),
      100,
    );
    const checked = new Map<string, boolean>();
    for (const order of expired) {
      const checkoutId = order.checkoutId;
      if (checkoutId && !checked.has(checkoutId)) {
        let paid = false;
        try {
          for (const p of await this.deps.paymentRepo.findUnpaidByCheckout(checkoutId)) {
            if (await this.captureIfPaid(p)) {
              paid = true;
              result.captured += 1;
            }
          }
        } catch {
          // Gateway unreachable: try again on the next run rather than cancel.
          checked.set(checkoutId, true);
          continue;
        }
        checked.set(checkoutId, paid);
      }
      if (checkoutId && checked.get(checkoutId)) continue;
      const cancelled = await this.deps.orders.expireUnpaidOrder(
        order.id,
        `Payment not received within ${windowMin} minutes`,
      );
      if (cancelled) result.expired += 1;
    }
    return result;
  }

  /** True when the gateway reports a captured payment that we now recorded. */
  private async captureIfPaid(payment: PaymentEntity): Promise<boolean> {
    const attempts = await this.deps.gateway.fetchOrderPayments(payment.gatewayOrderId);
    const captured = attempts.find(
      (a) => a.status === 'captured' && a.amount === toPaise(payment.amount),
    );
    if (!captured) return false;
    await this.capture(payment, captured.id);
    return true;
  }

  /**
   * Marks the gateway payment and its unpaid orders PAID, exactly once.
   * An order cancelled while the customer was paying still gets the money
   * recorded, plus a pending refund for an admin to send back.
   */
  private async capture(payment: PaymentEntity, gatewayPaymentId: string): Promise<void> {
    const paidAfterCancel: OrderEntity[] = [];
    const confirmed: OrderEntity[] = [];
    const first = await runTransaction(async (tx) => {
      if (!(await this.deps.paymentRepo.markPaid(payment.gatewayOrderId, gatewayPaymentId, tx))) {
        return false; // already captured (verify and webhook both arrive)
      }

      const orders = await this.deps.orderRepo.findByCheckout(payment.checkoutId, tx);
      for (const candidate of orders) {
        if (candidate.paymentMethod !== 'ONLINE') continue;
        const order = await this.deps.orderRepo.lockById(candidate.id, tx);
        if (!order || order.paymentStatus !== 'PENDING') continue;

        await this.deps.orderRepo.setPaymentStatus(order.id, ['PENDING'], 'PAID', tx);
        if (order.orderStatus === 'PENDING') {
          // The order was waiting for this payment: it is confirmed now.
          await this.deps.orderRepo.updateStatus(order.id, { orderStatus: 'CONFIRMED' }, tx);
          await this.deps.orderRepo.addStatusEvent(
            {
              orderId: order.id,
              fromStatus: 'PENDING',
              toStatus: 'CONFIRMED',
              actor: 'SYSTEM',
              note: 'Payment received',
            },
            tx,
          );
          confirmed.push(order);
        }
        if (order.orderStatus === 'CANCELLED') {
          await this.deps.refundRepo.create(
            {
              orderId: order.id,
              amount: order.total,
              reason: 'Paid after the order was cancelled',
              restockItems: [],
              requestedById: null,
            },
            tx,
          );
          paidAfterCancel.push(order);
        }
      }
      return true;
    });

    if (first) {
      for (const order of confirmed) {
        await this.deps.mailer?.order(order.id, 'confirmed');
        await this.notify(
          payment,
          `New Order ${order.orderNumber}`,
          `${order.customerName} placed an order worth ₹${order.total} (paid online)`,
          order,
        );
      }
      for (const order of paidAfterCancel) {
        await this.notify(
          payment,
          `Refund needed for ${order.orderNumber}`,
          `Payment arrived after ${order.orderNumber} was cancelled. A pending refund of ${order.total} was created.`,
          order,
        );
      }
    }
  }

  private async result(checkoutId: string): Promise<PaymentResult> {
    const orders = await this.deps.orderRepo.findByCheckout(checkoutId);
    const online = orders.filter((o) => o.paymentMethod === 'ONLINE');
    return {
      checkoutId,
      paid: online.length > 0 && online.every((o) => o.paymentStatus !== 'PENDING'),
      orders: orders.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        paymentStatus: o.paymentStatus,
      })),
    };
  }

  private async notify(
    payment: PaymentEntity,
    title: string,
    message: string,
    order?: OrderEntity,
  ): Promise<void> {
    if (!this.deps.auditRepo) return;
    await this.deps.auditRepo
      .createNotification({
        store: order?.store ?? null,
        type: 'ORDER',
        title,
        message,
        link: order ? `/admin/orders/${order.id}` : `/admin/orders?search=${payment.checkoutId}`,
      })
      .catch(() => {});
  }
}

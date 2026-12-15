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
  };
}

export class PaymentService {
  constructor(
    private readonly deps: {
      orderRepo: IOrderRepository;
      paymentRepo: IPaymentRepository;
      refundRepo: IRefundRepository;
      gateway: IPaymentGateway;
      auditRepo?: IAuditAndOperationsRepository;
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

    const payable = orders.filter(
      (o) =>
        o.paymentMethod === 'ONLINE' &&
        o.paymentStatus === 'PENDING' &&
        o.orderStatus !== 'CANCELLED',
    );
    if (payable.length === 0) {
      throw new ConflictError('There is nothing left to pay for this checkout');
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
      payment = await this.deps.paymentRepo.create({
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

  /**
   * Marks the gateway payment and its unpaid orders PAID, exactly once.
   * An order cancelled while the customer was paying still gets the money
   * recorded, plus a pending refund for an admin to send back.
   */
  private async capture(payment: PaymentEntity, gatewayPaymentId: string): Promise<void> {
    const paidAfterCancel: OrderEntity[] = [];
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

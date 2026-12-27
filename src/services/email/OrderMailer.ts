import type { IOrderRepository } from '../../domain/repositories/IOrderRepository';
import type { OrderEntity } from '../../domain/types/order';
import type { EmailOutbox } from './EmailOutbox';
import { firstName, noticeEmail, orderEmail, type OrderEmailKind, rupees } from './shopTemplates';
import type { RenderedEmail } from './templates';

/**
 * Tells customers what happened to their order. Call it after the change is
 * committed. It never throws and never waits for the mail server, so an email
 * problem cannot fail or slow down an order; the outbox retries failures.
 */
export class OrderMailer {
  constructor(
    private readonly outbox: Pick<EmailOutbox, 'queue' | 'dispatch'>,
    private readonly orderRepo: Pick<IOrderRepository, 'findById'>,
    private readonly siteUrl: string,
  ) {}

  async order(orderId: string, kind: OrderEmailKind): Promise<void> {
    await this.send(orderId, `order_${kind}`, (o) => orderEmail(o, kind, this.siteUrl));
  }

  async refunded(orderId: string, amount: number): Promise<void> {
    await this.send(orderId, 'order_refunded', (o) =>
      noticeEmail({
        store: o.store,
        subject: `Refund of ${rupees(amount)} for order ${o.orderNumber}`,
        heading: 'Your refund has been sent',
        text: [
          `Hi ${firstName(o.customerName)}, we have refunded ${rupees(amount)} for order ${o.orderNumber}.`,
          'Banks usually take a few working days to show it.',
        ],
        footer: `You are receiving this because of your order ${o.orderNumber}.`,
      }),
    );
  }

  async returnUpdate(
    orderId: string,
    status: 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'COMPLETED',
    note: string | null,
  ): Promise<void> {
    const about: Record<typeof status, [string, string]> = {
      REQUESTED: ['We received your return request', 'We will look at it and email you what happens next.'],
      APPROVED: ['Your return was approved', 'Please keep the items in their original packing. We will be in touch about the pickup.'],
      REJECTED: ['We could not accept your return', 'Please contact us if you think this is wrong.'],
      COMPLETED: ['Your return is complete', 'Any refund due is sent separately, and we email you when it goes out.'],
    };
    const [heading, body] = about[status];
    await this.send(orderId, `return_${status.toLowerCase()}`, (o) =>
      noticeEmail({
        store: o.store,
        subject: `${heading} – order ${o.orderNumber}`,
        heading,
        text: [`Order ${o.orderNumber}.`, ...(note ? [note] : []), body],
        footer: `You are receiving this because of your order ${o.orderNumber}.`,
      }),
    );
  }

  private async send(
    orderId: string,
    template: string,
    render: (order: OrderEntity) => RenderedEmail,
  ): Promise<void> {
    try {
      const order = await this.orderRepo.findById(orderId);
      if (!order) return;
      const id = await this.outbox.queue({
        to: order.customerEmail,
        template,
        email: render(order),
        refType: 'order',
        refId: order.id,
      });
      void this.outbox.dispatch([id]);
    } catch {
      // The order itself went through; its email is not worth failing it for.
    }
  }
}

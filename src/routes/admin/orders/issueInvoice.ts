import type { FastifyInstance, FastifyReply } from 'fastify';

import { ConflictError, NotFoundError } from '../../../utils/errors';
import { runTransaction } from '../../../utils/transaction';
import { invoiceBlocker, renderInvoicePdf } from './invoice';

/** Sends the order's invoice PDF, giving it an invoice number the first time. */
export async function issueInvoice(
  fastify: FastifyInstance,
  orderId: string,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const existing = await fastify.di.orderRepo.findById(orderId);
  if (!existing) throw new NotFoundError('Order not found');
  const blocker = invoiceBlocker(existing);
  if (blocker) throw new ConflictError(blocker);

  const order = await runTransaction((tx) => fastify.di.orderRepo.issueInvoiceNumber(orderId, tx));
  if (!order) throw new NotFoundError('Order not found');

  const [settings, refunds] = await Promise.all([
    fastify.di.storeSettingsRepo.findByStore(order.store),
    fastify.di.refundRepo.findByOrder(order.id),
  ]);
  const pdf = await renderInvoicePdf(order, settings, refunds);
  return reply
    .header('Content-Type', 'application/pdf')
    .header(
      'Content-Disposition',
      `attachment; filename="${order.invoiceNumber ?? order.orderNumber}.pdf"`,
    )
    .status(200)
    .send(pdf);
}

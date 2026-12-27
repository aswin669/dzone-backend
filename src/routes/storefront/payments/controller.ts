import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

import { LIMITS } from '../../../middleware/rateLimits';
import { BadRequestError } from '../../../utils/errors';

const startPaymentSchema = z.object({
  checkoutId: z.string().trim().min(4).max(64),
});

/** Field names as the Razorpay checkout widget returns them. */
const verifyPaymentSchema = z.object({
  razorpay_order_id: z.string().trim().min(1).max(64),
  razorpay_payment_id: z.string().trim().min(1).max(64),
  razorpay_signature: z.string().trim().min(1).max(256),
});

/**
 * Online payments. Public: a checkout ID is only good for paying that
 * checkout, and payment is confirmed by gateway signatures, never by the
 * client's word.
 */
const storefrontPaymentsController: FastifyPluginAsync = async (fastify) => {
  fastify.get(
    '/config',
    {
      schema: {
        tags: ['Payments'],
        summary: 'Which online payment methods are available (public key only)',
      },
    },
    async (_request, reply) =>
      reply.status(200).send({
        status: 'success',
        data: fastify.di.paymentService.publicConfig(),
      }),
  );

  fastify.post(
    '/razorpay/order',
    {
      config: LIMITS.payment,
      schema: {
        tags: ['Payments'],
        summary:
          'Start paying a checkout: returns the gateway order for every unpaid ONLINE order in it',
      },
    },
    async (request, reply) => {
      const body = startPaymentSchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid request', body.error.flatten());
      }
      const session = await fastify.di.paymentService.startCheckoutPayment(
        body.data.checkoutId,
      );
      return reply.status(200).send({ status: 'success', data: session });
    },
  );

  fastify.post(
    '/razorpay/verify',
    {
      config: LIMITS.payment,
      schema: {
        tags: ['Payments'],
        summary: 'Confirm a payment with the signature the checkout widget returned',
      },
    },
    async (request, reply) => {
      const body = verifyPaymentSchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid request', body.error.flatten());
      }
      const result = await fastify.di.paymentService.verifyCheckoutPayment({
        gatewayOrderId: body.data.razorpay_order_id,
        gatewayPaymentId: body.data.razorpay_payment_id,
        signature: body.data.razorpay_signature,
      });
      return reply.status(200).send({ status: 'success', data: result });
    },
  );

  // The webhook signature covers the exact bytes sent, so this route needs
  // the raw body. The parser is scoped to this child plugin only.
  await fastify.register(async (webhook) => {
    webhook.addContentTypeParser(
      'application/json',
      { parseAs: 'buffer', bodyLimit: 1024 * 1024 },
      (_request, body, done) => done(null, body),
    );

    webhook.post(
      '/razorpay/webhook',
      {
        schema: {
          tags: ['Payments'],
          summary: 'Razorpay webhook (payment.captured, order.paid, payment.failed)',
        },
      },
      async (request, reply) => {
        if (!Buffer.isBuffer(request.body)) {
          throw new BadRequestError('Expected a JSON body');
        }
        const signature = request.headers['x-razorpay-signature'];
        const outcome = await fastify.di.paymentService.handleWebhook(
          request.body,
          typeof signature === 'string' ? signature : undefined,
        );
        return reply.status(200).send({ status: 'success', data: outcome });
      },
    );
  });
};

export default storefrontPaymentsController;

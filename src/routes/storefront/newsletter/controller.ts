import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

import { prisma } from '../../../infrastructure/prisma';
import { LIMITS } from '../../../middleware/rateLimits';
import { BadRequestError } from '../../../utils/errors';
import { toPrismaStore } from '../../../utils/store';
import { normalizedStoreSchema } from '../../../utils/validation';

const bodySchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  store: normalizedStoreSchema,
});

const newsletterController: FastifyPluginAsync = async (fastify) => {
  fastify.post(
    '/',
    {
      config: LIMITS.contact,
      schema: { tags: ['Storefront Newsletter'], summary: 'Join a store’s newsletter' },
    },
    async (request, reply) => {
      const body = bodySchema.safeParse(request.body);
      if (!body.success) throw new BadRequestError('Please enter a valid email', body.error.flatten());
      const key = { email: body.data.email, store: toPrismaStore(body.data.store) };
      // The same answer whether or not the address was on the list already.
      await prisma.newsletterSubscriber.createMany({ data: [key], skipDuplicates: true });
      return reply.status(201).send({ status: 'success', data: { subscribed: true } });
    },
  );
};

export default newsletterController;

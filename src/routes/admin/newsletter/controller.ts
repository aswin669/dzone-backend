import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

import { prisma } from '../../../infrastructure/prisma';
import { requireAccess, requireAdmin, storeScopeGuard } from '../../../middleware/auth';
import { BadRequestError, NotFoundError } from '../../../utils/errors';
import { fromPrismaStore, toPrismaStore } from '../../../utils/store';
import { normalizedStoreSchema } from '../../../utils/validation';

const listQuerySchema = z.object({ store: normalizedStoreSchema.optional() });

const adminNewsletterController: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAdmin);
  fastify.addHook('preHandler', requireAccess({ read: 'customers.read', write: 'customers.write' }));
  fastify.addHook(
    'preHandler',
    storeScopeGuard({
      loadRecordStores: async (id) => {
        const row = await prisma.newsletterSubscriber.findUnique({ where: { id } });
        return row ? [fromPrismaStore(row.store)] : null;
      },
    }),
  );

  fastify.get(
    '/',
    {
      schema: {
        tags: ['Admin Newsletter'],
        security: [{ bearerAuth: [] }],
        summary: 'List newsletter subscribers',
      },
    },
    async (request, reply) => {
      const query = listQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid query parameters', query.error.flatten());
      }
      const rows = await prisma.newsletterSubscriber.findMany({
        where: query.data.store ? { store: toPrismaStore(query.data.store) } : {},
        orderBy: { createdAt: 'desc' },
      });
      return reply.status(200).send({
        status: 'success',
        data: rows.map((r) => ({ ...r, store: fromPrismaStore(r.store) })),
      });
    },
  );

  fastify.delete(
    '/:id',
    {
      schema: {
        tags: ['Admin Newsletter'],
        security: [{ bearerAuth: [] }],
        summary: 'Remove a subscriber',
      },
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const { count } = await prisma.newsletterSubscriber.deleteMany({ where: { id } });
      if (count === 0) throw new NotFoundError('Subscriber not found');
      return reply.status(200).send({ status: 'success', data: { id, deleted: true } });
    },
  );
};

export default adminNewsletterController;

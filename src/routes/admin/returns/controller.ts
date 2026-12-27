import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

import { requireAccess, requireAdmin, storeScopeGuard } from '../../../middleware/auth';
import { BadRequestError } from '../../../utils/errors';
import { normalizedStoreSchema } from '../../../utils/validation';

const listQuerySchema = z.object({
  store: normalizedStoreSchema.optional(),
  status: z.enum(['REQUESTED', 'APPROVED', 'REJECTED', 'COMPLETED']).optional(),
});
const idParamSchema = z.object({ id: z.string().cuid() });
const decideBodySchema = z.object({
  status: z.enum(['APPROVED', 'REJECTED', 'COMPLETED']),
  note: z.string().trim().max(1000).nullable().optional(),
});

const adminReturnsController: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAdmin);
  fastify.addHook('preHandler', requireAccess({ read: 'orders.read', write: 'orders.update' }));
  fastify.addHook(
    'preHandler',
    storeScopeGuard({
      loadRecordStores: async (id) => {
        const store = await fastify.di.returnService.storeOf(id);
        return store ? [store] : null;
      },
    }),
  );

  fastify.get(
    '/',
    {
      schema: {
        tags: ['Admin Returns'],
        security: [{ bearerAuth: [] }],
        summary: 'List return requests, newest first',
      },
    },
    async (request, reply) => {
      const query = listQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid query parameters', query.error.flatten());
      }
      const items = await fastify.di.returnService.listAdmin(query.data);
      return reply.status(200).send({ status: 'success', data: items });
    },
  );

  fastify.patch(
    '/:id',
    {
      schema: {
        tags: ['Admin Returns'],
        security: [{ bearerAuth: [] }],
        summary: 'Approve, reject or complete a return. Refunds are made on the order.',
      },
    },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      const body = decideBodySchema.safeParse(request.body);
      if (!params.success || !body.success) throw new BadRequestError('Invalid return decision');
      const updated = await fastify.di.returnService.decide(
        params.data.id,
        body.data,
        request.admin?.id ?? null,
      );
      return reply.status(200).send({ status: 'success', data: updated });
    },
  );
};

export default adminReturnsController;

import type { FastifyPluginAsync } from 'fastify';

import { requireAdmin, requirePermission } from '../../../middleware/auth';
import { BadRequestError } from '../../../utils/errors';
import { loginHistoryQuerySchema } from './dto';

const adminLoginHistoryController: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAdmin);
  fastify.addHook('preHandler', requirePermission('audit.read'));

  fastify.get(
    '/',
    {
      schema: {
        tags: ['Admin Audit & Security'],
        security: [{ bearerAuth: [] }],
        summary: 'List admin login history (Super Admin only)',
      },
    },
    async (request, reply) => {
      const query = loginHistoryQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid query parameters', query.error.flatten());
      }

      const data = await fastify.di.auditRepo.findLoginHistory(query.data);
      return reply.status(200).send({ status: 'success', data });
    },
  );
};

export default adminLoginHistoryController;

import type { FastifyPluginAsync } from 'fastify';

import { requireAccess, requireAdmin, storeScopeGuard } from '../../../middleware/auth';
import { BadRequestError } from '../../../utils/errors';
import {
  adminCustomerListQuerySchema,
  customerIdParamSchema,
  updateAdminCustomerBodySchema,
} from './dto';

const adminCustomersController: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAdmin);
  fastify.addHook('preHandler', requireAccess({ read: 'customers.read', write: 'customers.write' }));
  fastify.addHook('preHandler', storeScopeGuard());

  fastify.get(
    '/',
    {
      schema: {
        tags: ['Admin Customers'],
        security: [{ bearerAuth: [] }],
        summary: 'List customers with store/status/search filters and order stats',
      },
    },
    async (request, reply) => {
      const query = adminCustomerListQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid query parameters', query.error.flatten());
      }

      const result = await fastify.di.adminCustomerService.list(query.data);
      return reply.status(200).send({
        status: 'success',
        data: result.items,
        meta: result.meta,
      });
    },
  );

  fastify.get(
    '/:id',
    {
      schema: {
        tags: ['Admin Customers'],
        security: [{ bearerAuth: [] }],
        summary: 'Get single customer detail with addresses and order history',
      },
    },
    async (request, reply) => {
      const params = customerIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid customer ID', params.error.flatten());
      }

      const customer = await fastify.di.adminCustomerService.getById(
        params.data.id,
      );
      return reply.status(200).send({ status: 'success', data: customer });
    },
  );

  fastify.patch(
    '/:id',
    {
      schema: {
        tags: ['Admin Customers'],
        security: [{ bearerAuth: [] }],
        summary: 'Update customer status, tag, or notes',
      },
    },
    async (request, reply) => {
      const params = customerIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid customer ID', params.error.flatten());
      }

      const body = updateAdminCustomerBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid customer payload', body.error.flatten());
      }

      const updated = await fastify.di.adminCustomerService.update(
        params.data.id,
        body.data,
      );
      return reply.status(200).send({ status: 'success', data: updated });
    },
  );
};

export default adminCustomersController;

import type { FastifyPluginAsync } from 'fastify';

import { requireAdmin } from '../../../middleware/auth';
import { BadRequestError } from '../../../utils/errors';
import {
  adminContactListQuerySchema,
  contactIdParamSchema,
  updateContactStatusBodySchema,
} from './dto';

const adminContactsController: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAdmin);

  fastify.get(
    '/',
    {
      schema: {
        tags: ['Admin Contacts'],
        security: [{ bearerAuth: [] }],
        summary: 'List contact inquiries',
      },
    },
    async (request, reply) => {
      const query = adminContactListQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid query parameters', query.error.flatten());
      }

      const items = await fastify.di.contactService.listAdmin(query.data);
      return reply.status(200).send({ status: 'success', data: items });
    },
  );

  fastify.patch(
    '/:id',
    {
      schema: {
        tags: ['Admin Contacts'],
        security: [{ bearerAuth: [] }],
        summary: 'Update contact inquiry status',
      },
    },
    async (request, reply) => {
      const params = contactIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid contact ID', params.error.flatten());
      }
      const body = updateContactStatusBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid status payload', body.error.flatten());
      }

      const updated = await fastify.di.contactService.updateStatus(
        params.data.id,
        body.data.status,
      );
      return reply.status(200).send({ status: 'success', data: updated });
    },
  );
};

export default adminContactsController;

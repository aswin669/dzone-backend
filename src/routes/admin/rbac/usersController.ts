import type { FastifyPluginAsync } from 'fastify';

import { requireAdmin, requirePermission } from '../../../middleware/auth';
import { BadRequestError } from '../../../utils/errors';
import {
  createAdminOperatorBodySchema,
  rbacIdParamSchema,
  updateAdminOperatorBodySchema,
} from './dto';

const adminUsersController: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAdmin);
  fastify.addHook('preHandler', requirePermission('admins.manage'));

  fastify.get(
    '/',
    {
      schema: {
        tags: ['Admin RBAC'],
        security: [{ bearerAuth: [] }],
        summary: 'List all admin operators (Super Admin only)',
      },
    },
    async (_request, reply) => {
      const users = await fastify.di.adminRbacService.listUsers();
      return reply.status(200).send({ status: 'success', data: users });
    },
  );

  fastify.post(
    '/',
    {
      schema: {
        tags: ['Admin RBAC'],
        security: [{ bearerAuth: [] }],
        summary: 'Create admin operator (Super Admin only)',
      },
    },
    async (request, reply) => {
      const body = createAdminOperatorBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError(body.error.issues[0]?.message ?? 'Invalid admin user payload', body.error.flatten());
      }
      const created = await fastify.di.adminRbacService.createUser(body.data);
      return reply.status(201).send({ status: 'success', data: created });
    },
  );

  fastify.patch(
    '/:id',
    {
      schema: {
        tags: ['Admin RBAC'],
        security: [{ bearerAuth: [] }],
        summary: 'Update admin operator role or status (Super Admin only)',
      },
    },
    async (request, reply) => {
      const params = rbacIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid admin user ID', params.error.flatten());
      }
      const body = updateAdminOperatorBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError(body.error.issues[0]?.message ?? 'Invalid admin user payload', body.error.flatten());
      }
      const updated = await fastify.di.adminRbacService.updateUser(
        params.data.id,
        body.data,
      );
      return reply.status(200).send({ status: 'success', data: updated });
    },
  );

  fastify.delete(
    '/:id',
    {
      schema: {
        tags: ['Admin RBAC'],
        security: [{ bearerAuth: [] }],
        summary: 'Delete admin operator (Super Admin only)',
      },
    },
    async (request, reply) => {
      const params = rbacIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid admin user ID', params.error.flatten());
      }
      await fastify.di.adminRbacService.deleteUser(
        params.data.id,
        request.admin!.id,
      );
      return reply.status(200).send({
        status: 'success',
        data: { id: params.data.id, deleted: true },
      });
    },
  );
};

export default adminUsersController;

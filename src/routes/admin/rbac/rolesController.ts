import type { FastifyPluginAsync } from 'fastify';

import { requireAdmin, requirePermission } from '../../../middleware/auth';
import { BadRequestError } from '../../../utils/errors';
import { PERMISSION_CATALOG } from '../../../utils/permissions';
import {
  createAdminRoleBodySchema,
  rbacIdParamSchema,
  updateAdminRoleBodySchema,
} from './dto';

const adminRolesController: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAdmin);

  fastify.get(
    '/permissions',
    {
      schema: {
        tags: ['Admin RBAC'],
        security: [{ bearerAuth: [] }],
        summary:
          'Permission catalog for role editing. Legacy module keys (catalog, orders, ...) still grant every action in their module.',
      },
    },
    async (_request, reply) =>
      reply.status(200).send({ status: 'success', data: PERMISSION_CATALOG }),
  );

  fastify.get(
    '/',
    {
      schema: {
        tags: ['Admin RBAC'],
        security: [{ bearerAuth: [] }],
        summary: 'List all admin roles with user counts',
      },
    },
    async (_request, reply) => {
      const roles = await fastify.di.adminRbacService.listRoles();
      return reply.status(200).send({ status: 'success', data: roles });
    },
  );

  fastify.post(
    '/',
    {
      preHandler: [requirePermission('admins.manage')],
      schema: {
        tags: ['Admin RBAC'],
        security: [{ bearerAuth: [] }],
        summary: 'Create admin role (Super Admin only)',
      },
    },
    async (request, reply) => {
      const body = createAdminRoleBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid role payload', body.error.flatten());
      }
      const created = await fastify.di.adminRbacService.createRole(body.data);
      return reply.status(201).send({ status: 'success', data: created });
    },
  );

  fastify.patch(
    '/:id',
    {
      preHandler: [requirePermission('admins.manage')],
      schema: {
        tags: ['Admin RBAC'],
        security: [{ bearerAuth: [] }],
        summary: 'Update admin role permissions (Super Admin only)',
      },
    },
    async (request, reply) => {
      const params = rbacIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid role ID', params.error.flatten());
      }
      const body = updateAdminRoleBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid role payload', body.error.flatten());
      }
      const updated = await fastify.di.adminRbacService.updateRole(
        params.data.id,
        body.data,
      );
      return reply.status(200).send({ status: 'success', data: updated });
    },
  );
};

export default adminRolesController;

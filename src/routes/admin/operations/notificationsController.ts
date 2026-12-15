import type { FastifyPluginAsync } from 'fastify';

import { requireAdmin, storeScopeGuard } from '../../../middleware/auth';
import { BadRequestError, NotFoundError } from '../../../utils/errors';
import {
  notificationIdParamSchema,
  notificationsQuerySchema,
  readAllNotificationsBodySchema,
} from './dto';

const adminNotificationsController: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAdmin);
  fastify.addHook('preHandler', storeScopeGuard());

  fastify.get(
    '/',
    {
      schema: {
        tags: ['Admin Notifications'],
        security: [{ bearerAuth: [] }],
        summary: 'Get admin notifications and unread count',
      },
    },
    async (request, reply) => {
      const query = notificationsQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid query parameters', query.error.flatten());
      }

      const data = await fastify.di.auditRepo.findNotifications(query.data);
      return reply.status(200).send({ status: 'success', data });
    },
  );

  fastify.patch(
    '/:id/read',
    {
      schema: {
        tags: ['Admin Notifications'],
        security: [{ bearerAuth: [] }],
        summary: 'Mark a notification as read',
      },
    },
    async (request, reply) => {
      const params = notificationIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid notification ID', params.error.flatten());
      }

      const updated = await fastify.di.auditRepo.markNotificationRead(
        params.data.id,
      );
      if (!updated) {
        throw new NotFoundError('Notification not found');
      }

      return reply.status(200).send({ status: 'success', data: updated });
    },
  );

  fastify.post(
    '/read-all',
    {
      schema: {
        tags: ['Admin Notifications'],
        security: [{ bearerAuth: [] }],
        summary: 'Mark all notifications as read',
      },
    },
    async (request, reply) => {
      const body = readAllNotificationsBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid payload', body.error.flatten());
      }

      const markedCount = await fastify.di.auditRepo.markAllNotificationsRead(
        body.data?.store,
      );
      return reply.status(200).send({
        status: 'success',
        data: { markedRead: markedCount },
      });
    },
  );
};

export default adminNotificationsController;

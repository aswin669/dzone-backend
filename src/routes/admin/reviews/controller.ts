import type { FastifyPluginAsync } from 'fastify';

import { requireAccess, requireAdmin, storeScopeGuard } from '../../../middleware/auth';
import { BadRequestError } from '../../../utils/errors';
import {
  adminReviewListQuerySchema,
  moderateReviewBodySchema,
  reviewIdParamSchema,
} from './dto';

const adminReviewsController: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAdmin);
  fastify.addHook('preHandler', requireAccess({ read: 'reviews.moderate', write: 'reviews.moderate' }));
  fastify.addHook('preHandler', storeScopeGuard());

  fastify.get(
    '/',
    {
      schema: {
        tags: ['Admin Reviews'],
        security: [{ bearerAuth: [] }],
        summary: 'List reviews with store/status/product filters',
      },
    },
    async (request, reply) => {
      const query = adminReviewListQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid query parameters', query.error.flatten());
      }

      const result = await fastify.di.reviewService.listAdminReviews(query.data);
      return reply.status(200).send({
        status: 'success',
        data: result.items,
        meta: result.meta,
      });
    },
  );

  fastify.patch(
    '/:id',
    {
      schema: {
        tags: ['Admin Reviews'],
        security: [{ bearerAuth: [] }],
        summary: 'Approve/reject/feature review and recalculate product rating',
      },
    },
    async (request, reply) => {
      const params = reviewIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid review ID', params.error.flatten());
      }
      const body = moderateReviewBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid moderation payload', body.error.flatten());
      }

      const updated = await fastify.di.reviewService.moderateReview(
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
        tags: ['Admin Reviews'],
        security: [{ bearerAuth: [] }],
        summary: 'Delete review and recalculate product rating',
      },
    },
    async (request, reply) => {
      const params = reviewIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid review ID', params.error.flatten());
      }

      await fastify.di.reviewService.deleteReview(params.data.id);
      return reply.status(200).send({
        status: 'success',
        data: { id: params.data.id, deleted: true },
      });
    },
  );
};

export default adminReviewsController;

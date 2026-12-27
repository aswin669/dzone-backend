import type { FastifyPluginAsync } from 'fastify';

import { type JwtPayload, optionalAuth } from '../../../middleware/auth';
import { LIMITS } from '../../../middleware/rateLimits';
import { BadRequestError } from '../../../utils/errors';
import {
  createReviewBodySchema,
  featuredReviewsQuerySchema,
  reviewProductIdParamSchema,
} from './dto';

const storefrontReviewsController: FastifyPluginAsync = async (fastify) => {
  fastify.get(
    '/products/:productId/reviews',
    {
      schema: {
        tags: ['Storefront Reviews'],
        summary: 'Get approved reviews for a product',
      },
    },
    async (request, reply) => {
      const params = reviewProductIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid product ID', params.error.flatten());
      }
      const reviews = await fastify.di.reviewService.getProductReviews(
        params.data.productId,
      );
      return reply.status(200).send({ status: 'success', data: reviews });
    },
  );

  fastify.post(
    '/products/:productId/reviews',
    {
      config: LIMITS.review,
      preHandler: [optionalAuth],
      schema: {
        tags: ['Storefront Reviews'],
        summary: 'Submit a product review (starts in PENDING status)',
      },
    },
    async (request, reply) => {
      const params = reviewProductIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid product ID', params.error.flatten());
      }
      const body = createReviewBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError(
          'Rating (1-5) and comment are required',
          body.error.flatten(),
        );
      }

      const jwtUser = request.user as JwtPayload | undefined;
      let userName: string | null = null;
      if (jwtUser) {
        const userRecord = await fastify.di.userRepo.findById(jwtUser.sub);
        userName = userRecord?.name ?? null;
      }

      const created = await fastify.di.reviewService.createReview({
        productId: params.data.productId,
        userId: jwtUser?.sub ?? null,
        userName,
        ...body.data,
      });
      return reply.status(201).send({ status: 'success', data: created });
    },
  );

  fastify.get(
    '/reviews/featured',
    {
      schema: {
        tags: ['Storefront Reviews'],
        summary: 'Get featured approved reviews for storefront homepage',
      },
    },
    async (request, reply) => {
      const query = featuredReviewsQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid query parameters', query.error.flatten());
      }

      const reviews = await fastify.di.reviewService.getFeaturedReviews(
        query.data.limit,
        query.data.store,
      );
      return reply.status(200).send({ status: 'success', data: reviews });
    },
  );
};

export default storefrontReviewsController;

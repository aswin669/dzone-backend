import type { FastifyPluginAsync } from 'fastify';

import { type JwtPayload, requireAuth } from '../../../middleware/auth';
import { LIMITS } from '../../../middleware/rateLimits';
import { BadRequestError } from '../../../utils/errors';
import {
  syncWishlistBodySchema,
  toggleWishlistBodySchema,
  wishlistProductParamSchema,
  wishlistQuerySchema,
} from './dto';

const storefrontWishlistController: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAuth);

  fastify.get(
    '/',
    {
      schema: {
        tags: ['Storefront Wishlist'],
        security: [{ bearerAuth: [] }],
        summary: 'Get logged-in customer wishlist (optional ?store= filter)',
      },
    },
    async (request, reply) => {
      const query = wishlistQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid query parameters', query.error.flatten());
      }

      const user = request.user as JwtPayload;
      const items = await fastify.di.wishlistService.getWishlist(
        user.sub,
        query.data.store,
      );
      return reply.status(200).send({ status: 'success', data: items });
    },
  );

  fastify.post(
    '/toggle',
    {
      config: LIMITS.shopping,
      schema: {
        tags: ['Storefront Wishlist'],
        security: [{ bearerAuth: [] }],
        summary: 'Toggle product in wishlist (add or remove)',
      },
    },
    async (request, reply) => {
      const body = toggleWishlistBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('productId is required', body.error.flatten());
      }

      const user = request.user as JwtPayload;
      const result = await fastify.di.wishlistService.toggleWishlist(
        user.sub,
        body.data.productId,
        body.data.store,
      );
      return reply
        .status(result.wishlisted ? 201 : 200)
        .send({ status: 'success', data: result });
    },
  );

  fastify.post(
    '/sync',
    {
      config: LIMITS.shopping,
      schema: {
        tags: ['Storefront Wishlist'],
        security: [{ bearerAuth: [] }],
        summary: 'Sync guest localStorage wishlist on login',
      },
    },
    async (request, reply) => {
      const body = syncWishlistBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid productIds payload', body.error.flatten());
      }

      const user = request.user as JwtPayload;
      const productIds = await fastify.di.wishlistService.syncWishlist(
        user.sub,
        body.data.productIds,
        body.data.store,
      );
      return reply
        .status(200)
        .send({ status: 'success', data: { productIds } });
    },
  );

  fastify.delete(
    '/:productId',
    {
      config: LIMITS.shopping,
      schema: {
        tags: ['Storefront Wishlist'],
        security: [{ bearerAuth: [] }],
        summary: 'Remove product from wishlist',
      },
    },
    async (request, reply) => {
      const params = wishlistProductParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid productId', params.error.flatten());
      }
      const query = wishlistQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid query parameters', query.error.flatten());
      }

      const user = request.user as JwtPayload;
      await fastify.di.wishlistService.removeWishlistItem(
        user.sub,
        params.data.productId,
        query.data.store,
      );
      return reply.status(200).send({
        status: 'success',
        data: { productId: params.data.productId, removed: true },
      });
    },
  );
};

export default storefrontWishlistController;

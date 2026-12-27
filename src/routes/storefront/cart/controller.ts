import type { FastifyPluginAsync, FastifyRequest } from 'fastify';

import type { CartIdentity } from '../../../domain/types/cart';
import type { StoreSlug } from '../../../domain/types/catalog';
import {
  type JwtPayload,
  optionalAuth,
  requireAuth,
} from '../../../middleware/auth';
import { LIMITS } from '../../../middleware/rateLimits';
import { BadRequestError } from '../../../utils/errors';
import {
  addCartItemBodySchema,
  cartItemIdParamSchema,
  cartQuerySchema,
  mergeCartBodySchema,
  updateCartItemQtyBodySchema,
} from './dto';

function resolveCartIdentity(request: FastifyRequest): CartIdentity {
  const user = request.user as JwtPayload | undefined;
  const rawGuestId = request.headers['x-cart-id'];
  const guestId =
    typeof rawGuestId === 'string' && rawGuestId.trim().length > 0
      ? rawGuestId.trim()
      : null;

  return {
    userId: user?.sub ?? null,
    guestId,
  };
}

/** ?store=: act on, and answer with, only that storefront's cart. */
function storeFromQuery(request: FastifyRequest): StoreSlug | undefined {
  const query = cartQuerySchema.safeParse(request.query);
  if (!query.success) {
    throw new BadRequestError('Invalid query parameters', query.error.flatten());
  }
  return query.data.store;
}

const storefrontCartController: FastifyPluginAsync = async (fastify) => {
  fastify.get(
    '/',
    {
      preHandler: [optionalAuth],
      schema: {
        tags: ['Storefront Cart'],
        summary: 'Get authenticated or guest (x-cart-id) cart with live product/variant details',
      },
    },
    async (request, reply) => {
      const query = cartQuerySchema.safeParse(request.query);
      if (!query.success) {
        throw new BadRequestError('Invalid query parameters', query.error.flatten());
      }

      const cart = await fastify.di.cartService.getCart(
        resolveCartIdentity(request),
        query.data.store,
      );
      return reply.status(200).send({ status: 'success', data: cart });
    },
  );

  fastify.post(
    '/items',
    {
      config: LIMITS.shopping,
      preHandler: [optionalAuth],
      schema: {
        tags: ['Storefront Cart'],
        summary: 'Add an item to cart (validates variant/product stock)',
      },
    },
    async (request, reply) => {
      const body = addCartItemBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid cart item payload', body.error.flatten());
      }

      // The storefront may come in the body or, like GET /cart, as ?store=.
      const query = cartQuerySchema.safeParse(request.query);
      const cart = await fastify.di.cartService.addItem(
        resolveCartIdentity(request),
        {
          ...body.data,
          store: body.data.store ?? (query.success ? query.data.store : undefined),
        },
      );
      return reply.status(201).send({ status: 'success', data: cart });
    },
  );

  fastify.patch(
    '/items/:itemId',
    {
      config: LIMITS.shopping,
      preHandler: [optionalAuth],
      schema: {
        tags: ['Storefront Cart'],
        summary: 'Update cart item quantity (removes item if qty <= 0)',
      },
    },
    async (request, reply) => {
      const params = cartItemIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid cart item ID', params.error.flatten());
      }
      const body = updateCartItemQtyBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid quantity payload', body.error.flatten());
      }

      const cart = await fastify.di.cartService.updateItemQty(
        resolveCartIdentity(request),
        params.data.itemId,
        body.data.qty,
        storeFromQuery(request),
      );
      return reply.status(200).send({ status: 'success', data: cart });
    },
  );

  fastify.delete(
    '/items/:itemId',
    {
      config: LIMITS.shopping,
      preHandler: [optionalAuth],
      schema: {
        tags: ['Storefront Cart'],
        summary: 'Remove a single line item from cart',
      },
    },
    async (request, reply) => {
      const params = cartItemIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid cart item ID', params.error.flatten());
      }

      const cart = await fastify.di.cartService.removeItem(
        resolveCartIdentity(request),
        params.data.itemId,
        storeFromQuery(request),
      );
      return reply.status(200).send({ status: 'success', data: cart });
    },
  );

  fastify.delete(
    '/',
    {
      config: LIMITS.shopping,
      preHandler: [optionalAuth],
      schema: {
        tags: ['Storefront Cart'],
        summary: 'Clear all items in cart',
      },
    },
    async (request, reply) => {
      const cart = await fastify.di.cartService.clearCart(
        resolveCartIdentity(request),
        storeFromQuery(request),
      );
      return reply.status(200).send({ status: 'success', data: cart });
    },
  );

  fastify.post(
    '/merge',
    {
      config: LIMITS.shopping,
      preHandler: [requireAuth],
      schema: {
        tags: ['Storefront Cart'],
        security: [{ bearerAuth: [] }],
        summary: 'Merge guest x-cart-id or localStorage items into customer cart',
      },
    },
    async (request, reply) => {
      const body = mergeCartBodySchema.safeParse(request.body ?? {});
      if (!body.success) {
        throw new BadRequestError('Invalid merge payload', body.error.flatten());
      }

      const user = request.user as JwtPayload;
      const rawGuestId = request.headers['x-cart-id'];
      const guestId =
        typeof rawGuestId === 'string' && rawGuestId.trim().length > 0
          ? rawGuestId.trim()
          : null;

      const cart = await fastify.di.cartService.mergeCart(
        user.sub,
        guestId,
        body.data.items ?? [],
        storeFromQuery(request),
      );
      return reply.status(200).send({ status: 'success', data: cart });
    },
  );
};

export default storefrontCartController;

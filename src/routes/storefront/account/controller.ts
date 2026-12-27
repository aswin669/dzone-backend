import type { FastifyPluginAsync } from 'fastify';

import { type JwtPayload, requireAuth } from '../../../middleware/auth';
import { BadRequestError } from '../../../utils/errors';
import { issueMessage } from '../../../utils/fields';
import {
  addressIdParamSchema,
  createAddressBodySchema,
  updateAddressBodySchema,
  updateProfileBodySchema,
} from './dto';

const storefrontAccountController: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAuth);

  fastify.get(
    '/me',
    {
      schema: {
        tags: ['Storefront Account'],
        security: [{ bearerAuth: [] }],
        summary: 'Get logged-in customer profile',
      },
    },
    async (request, reply) => {
      const user = request.user as JwtPayload;
      const profile = await fastify.di.accountService.getMyProfile(user.sub);
      return reply.status(200).send({ status: 'success', data: profile });
    },
  );

  fastify.patch(
    '/me',
    {
      schema: {
        tags: ['Storefront Account'],
        security: [{ bearerAuth: [] }],
        summary: 'Update logged-in customer profile',
      },
    },
    async (request, reply) => {
      const body = updateProfileBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError(issueMessage(body.error, 'Please check your details'), body.error.flatten());
      }
      const user = request.user as JwtPayload;
      const updated = await fastify.di.accountService.updateMyProfile(
        user.sub,
        body.data,
      );
      return reply.status(200).send({ status: 'success', data: updated });
    },
  );

  fastify.get(
    '/addresses',
    {
      schema: {
        tags: ['Storefront Account'],
        security: [{ bearerAuth: [] }],
        summary: 'List saved addresses for logged-in customer',
      },
    },
    async (request, reply) => {
      const user = request.user as JwtPayload;
      const addresses = await fastify.di.accountService.listAddresses(user.sub);
      return reply.status(200).send({ status: 'success', data: addresses });
    },
  );

  fastify.post(
    '/addresses',
    {
      schema: {
        tags: ['Storefront Account'],
        security: [{ bearerAuth: [] }],
        summary: 'Create a new saved address',
      },
    },
    async (request, reply) => {
      const body = createAddressBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError(issueMessage(body.error, 'Please check the address'), body.error.flatten());
      }
      const user = request.user as JwtPayload;
      const created = await fastify.di.accountService.createAddress(
        user.sub,
        body.data,
      );
      return reply.status(201).send({ status: 'success', data: created });
    },
  );

  fastify.patch(
    '/addresses/:id',
    {
      schema: {
        tags: ['Storefront Account'],
        security: [{ bearerAuth: [] }],
        summary: 'Update a saved address',
      },
    },
    async (request, reply) => {
      const params = addressIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid address ID', params.error.flatten());
      }
      const body = updateAddressBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError(issueMessage(body.error, 'Please check the address'), body.error.flatten());
      }
      const user = request.user as JwtPayload;
      const updated = await fastify.di.accountService.updateAddress(
        user.sub,
        params.data.id,
        body.data,
      );
      return reply.status(200).send({ status: 'success', data: updated });
    },
  );

  fastify.delete(
    '/addresses/:id',
    {
      schema: {
        tags: ['Storefront Account'],
        security: [{ bearerAuth: [] }],
        summary: 'Delete a saved address',
      },
    },
    async (request, reply) => {
      const params = addressIdParamSchema.safeParse(request.params);
      if (!params.success) {
        throw new BadRequestError('Invalid address ID', params.error.flatten());
      }
      const user = request.user as JwtPayload;
      await fastify.di.accountService.deleteAddress(user.sub, params.data.id);
      return reply.status(200).send({
        status: 'success',
        data: { id: params.data.id, deleted: true },
      });
    },
  );
};

export default storefrontAccountController;

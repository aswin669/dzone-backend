import type { FastifyPluginAsync } from 'fastify';

import { BadRequestError } from '../../../utils/errors';
import {
  customerLoginBodySchema,
  customerRegisterBodySchema,
  forgotPasswordBodySchema,
  refreshTokenBodySchema,
  resetPasswordBodySchema,
} from './dto';

const storefrontAuthController: FastifyPluginAsync = async (fastify) => {
  fastify.post(
    '/register',
    {
      schema: {
        tags: ['Storefront Auth'],
        summary: 'Register a customer account',
        body: {
          type: 'object',
          required: ['email', 'password'],
          properties: {
            email: { type: 'string', format: 'email' },
            password: { type: 'string', minLength: 6 },
            name: { type: ['string', 'null'] },
          },
        },
      },
    },
    async (request, reply) => {
      const body = customerRegisterBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid registration payload', body.error.flatten());
      }

      const result = await fastify.di.customerAuthService.register(body.data);
      return reply.status(201).send({ status: 'success', data: result });
    },
  );

  fastify.post(
    '/login',
    {
      schema: {
        tags: ['Storefront Auth'],
        summary: 'Login as customer (or admin)',
        body: {
          type: 'object',
          required: ['email', 'password'],
          properties: {
            email: { type: 'string', format: 'email' },
            password: { type: 'string' },
          },
        },
      },
    },
    async (request, reply) => {
      const body = customerLoginBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid login payload', body.error.flatten());
      }

      const result = await fastify.di.customerAuthService.login(
        body.data.email,
        body.data.password,
      );
      return reply.status(200).send({ status: 'success', data: result });
    },
  );

  fastify.post(
    '/refresh',
    {
      schema: {
        tags: ['Storefront Auth'],
        summary: 'Exchange a refresh token for a new access + refresh token pair',
        body: {
          type: 'object',
          required: ['refreshToken'],
          properties: {
            refreshToken: { type: 'string' },
          },
        },
      },
    },
    async (request, reply) => {
      const body = refreshTokenBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid refresh payload', body.error.flatten());
      }

      const result = await fastify.di.customerAuthService.refresh(
        body.data.refreshToken,
      );
      return reply.status(200).send({ status: 'success', data: result });
    },
  );

  fastify.post(
    '/logout',
    {
      schema: {
        tags: ['Storefront Auth'],
        summary: 'Revoke a refresh token (logout)',
        body: {
          type: 'object',
          required: ['refreshToken'],
          properties: {
            refreshToken: { type: 'string' },
          },
        },
      },
    },
    async (request, reply) => {
      const body = refreshTokenBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid logout payload', body.error.flatten());
      }

      const result = await fastify.di.customerAuthService.logout(
        body.data.refreshToken,
      );
      return reply.status(200).send({ status: 'success', data: result });
    },
  );

  fastify.post(
    '/forgot-password',
    {
      schema: {
        tags: ['Storefront Auth'],
        summary: 'Send password reset link if email is registered',
        body: {
          type: 'object',
          required: ['email'],
          properties: {
            email: { type: 'string', format: 'email' },
          },
        },
      },
    },
    async (request, reply) => {
      const body = forgotPasswordBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Email is required', body.error.flatten());
      }

      const result = await fastify.di.customerAuthService.forgotPassword(
        body.data.email,
      );
      return reply.status(200).send({ status: 'success', data: result });
    },
  );

  fastify.post(
    '/reset-password',
    {
      schema: {
        tags: ['Storefront Auth'],
        summary: 'Reset password using token from email',
        body: {
          type: 'object',
          required: ['token', 'newPassword'],
          properties: {
            token: { type: 'string' },
            newPassword: { type: 'string', minLength: 8 },
          },
        },
      },
    },
    async (request, reply) => {
      const body = resetPasswordBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError(
          'Valid token and password (min 8 chars) are required',
          body.error.flatten(),
        );
      }

      const result = await fastify.di.customerAuthService.resetPassword(
        body.data.token,
        body.data.newPassword,
      );
      return reply.status(200).send({ status: 'success', data: result });
    },
  );
};

export default storefrontAuthController;

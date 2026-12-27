import type { FastifyPluginAsync } from 'fastify';

import { requireAdmin } from '../../../middleware/auth';
import { clientIp, enforceLimit, LIMITS, LOGIN_PER_ACCOUNT } from '../../../middleware/rateLimits';
import { BadRequestError } from '../../../utils/errors';
import { effectivePermissions } from '../../../utils/permissions';
import { adminLoginBodySchema, refreshTokenBodySchema } from './dto';

const adminRbacAuthController: FastifyPluginAsync = async (fastify) => {
  const loginLimiter = fastify.createRateLimit(LOGIN_PER_ACCOUNT);

  fastify.post(
    '/login',
    {
      config: LIMITS.login,
      schema: {
        tags: ['Admin Auth'],
        summary: 'Admin login (returns JWT + role permissions)',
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
      const body = adminLoginBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError('Invalid login payload', body.error.flatten());
      }

      await enforceLimit(loginLimiter, request);
      const result = await fastify.di.adminRbacService.login(
        body.data.email,
        body.data.password,
        {
          ipAddress: clientIp(request),
          userAgent:
            typeof request.headers['user-agent'] === 'string'
              ? request.headers['user-agent']
              : null,
        },
      );
      return reply.status(200).send({
        status: 'success',
        data: {
          ...result,
          admin: {
            ...result.admin,
            effectivePermissions: effectivePermissions(
              result.admin.role.permissions,
            ),
          },
        },
      });
    },
  );

  fastify.post(
    '/refresh',
    {
      config: LIMITS.refresh,
      schema: {
        tags: ['Admin Auth'],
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

      const result = await fastify.di.adminRbacService.refresh(
        body.data.refreshToken,
      );
      return reply.status(200).send({ status: 'success', data: result });
    },
  );

  fastify.post(
    '/logout',
    {
      schema: {
        tags: ['Admin Auth'],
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

      const result = await fastify.di.adminRbacService.logout(
        body.data.refreshToken,
      );
      return reply.status(200).send({ status: 'success', data: result });
    },
  );

  fastify.get(
    '/me',
    {
      preHandler: [requireAdmin],
      schema: {
        tags: ['Admin Auth'],
        security: [{ bearerAuth: [] }],
        summary: 'Get current logged-in admin operator + role + permissions',
      },
    },
    async (request, reply) => {
      const admin = await fastify.di.adminRbacService.getMe(request.admin!.id);
      return reply.status(200).send({
        status: 'success',
        data: {
          ...admin,
          effectivePermissions: effectivePermissions(admin.role.permissions),
        },
      });
    },
  );
};

export default adminRbacAuthController;

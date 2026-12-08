import type { FastifyPluginAsync } from 'fastify';

import { requireAdmin, requirePermission } from '../../../middleware/auth';
import { BadRequestError } from '../../../utils/errors';
import {
  adminCategoryListQuerySchema,
  categoryIdParamSchema,
  createCategoryBodySchema,
  updateCategoryBodySchema,
  updateCategoryStatusBodySchema,
} from './dto';
import { categoryEntitySchema } from './schema';

const adminCategoriesController: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAdmin);
  fastify.addHook('preHandler', requirePermission('catalog'));

  fastify.get(
    '/',
    {
      schema: {
        tags: ['Admin Categories'],
        response: {
          200: {
            type: 'object',
            properties: {
              status: { type: 'string' },
              data: { type: 'array', items: categoryEntitySchema },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const parsed = adminCategoryListQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        throw new BadRequestError('Invalid query parameters', parsed.error.flatten());
      }

      const items = await fastify.di.adminCategoryService.list(parsed.data);
      return reply.status(200).send({ status: 'success', data: items });
    },
  );

  fastify.get('/:id', async (request, reply) => {
    const params = categoryIdParamSchema.safeParse(request.params);
    if (!params.success) {
      throw new BadRequestError('Invalid category ID', params.error.flatten());
    }

    const item = await fastify.di.adminCategoryService.getById(params.data.id);
    return reply.status(200).send({ status: 'success', data: item });
  });

  fastify.post('/', async (request, reply) => {
    const body = createCategoryBodySchema.safeParse(request.body);
    if (!body.success) {
      throw new BadRequestError('Invalid category payload', body.error.flatten());
    }

    const created = await fastify.di.adminCategoryService.create(body.data);
    return reply.status(201).send({ status: 'success', data: created });
  });

  const handleUpdate = async (
    request: { params: unknown; body: unknown },
    reply: { status: (code: number) => { send: (payload: unknown) => unknown } },
  ) => {
    const params = categoryIdParamSchema.safeParse(request.params);
    if (!params.success) {
      throw new BadRequestError('Invalid category ID', params.error.flatten());
    }

    const body = updateCategoryBodySchema.safeParse(request.body);
    if (!body.success) {
      throw new BadRequestError('Invalid category payload', body.error.flatten());
    }

    const updated = await fastify.di.adminCategoryService.update(
      params.data.id,
      body.data,
    );
    return reply.status(200).send({ status: 'success', data: updated });
  };

  fastify.put('/:id', handleUpdate);
  fastify.patch('/:id', handleUpdate);

  fastify.patch('/:id/status', async (request, reply) => {
    const params = categoryIdParamSchema.safeParse(request.params);
    if (!params.success) {
      throw new BadRequestError('Invalid category ID', params.error.flatten());
    }

    const body = updateCategoryStatusBodySchema.safeParse(request.body);
    if (!body.success) {
      throw new BadRequestError('Invalid status payload', body.error.flatten());
    }

    const updated = await fastify.di.adminCategoryService.updateStatus(
      params.data.id,
      body.data.status,
    );
    return reply.status(200).send({ status: 'success', data: updated });
  });

  fastify.delete('/:id', async (request, reply) => {
    const params = categoryIdParamSchema.safeParse(request.params);
    if (!params.success) {
      throw new BadRequestError('Invalid category ID', params.error.flatten());
    }

    await fastify.di.adminCategoryService.delete(params.data.id);
    return reply.status(200).send({
      status: 'success',
      data: { id: params.data.id, deleted: true },
    });
  });
};

export default adminCategoriesController;

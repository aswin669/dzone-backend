import type { FastifyPluginAsync } from 'fastify';

import { LIMITS } from '../../../middleware/rateLimits';
import { BadRequestError } from '../../../utils/errors';
import { createContactBodySchema } from './dto';

const storefrontContactController: FastifyPluginAsync = async (fastify) => {
  fastify.post(
    '/',
    {
      config: LIMITS.contact,
      schema: {
        tags: ['Storefront Contact'],
        summary: 'Submit a public contact inquiry',
      },
    },
    async (request, reply) => {
      const body = createContactBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new BadRequestError(
          'Name, email, and message are required',
          body.error.flatten(),
        );
      }

      const inquiry = await fastify.di.contactService.submit(body.data);
      return reply.status(201).send({ status: 'success', data: inquiry });
    },
  );
};

export default storefrontContactController;

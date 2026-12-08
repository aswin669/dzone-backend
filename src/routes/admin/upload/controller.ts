import type { FastifyPluginAsync } from 'fastify';

import { requireAdmin } from '../../../middleware/auth';
import { BadRequestError } from '../../../utils/errors';

const adminUploadController: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAdmin);

  fastify.post(
    '/',
    {
      schema: {
        tags: ['Admin Upload'],
        security: [{ bearerAuth: [] }],
        summary: 'Upload category or product image (multipart/form-data)',
      },
    },
    async (request, reply) => {
    const file = await request.file();
    if (!file) {
      throw new BadRequestError('No file uploaded. Use multipart field "file".');
    }

    const buffer = await file.toBuffer();
    if (buffer.length === 0) {
      throw new BadRequestError('Uploaded file is empty');
    }

    const result = await fastify.di.mediaStorageService.upload({
      filename: file.filename,
      mimeType: file.mimetype,
      buffer,
    });

    return reply.status(201).send({
      status: 'success',
      data: result,
    });
  });
};

export default adminUploadController;

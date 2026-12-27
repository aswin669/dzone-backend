import type { FastifyPluginAsync } from 'fastify';
import { z, type ZodTypeAny } from 'zod';

import { clientIp } from '../../../middleware/rateLimits';
import { BadRequestError } from '../../../utils/errors';
import {
  respondBodySchema,
  statusLookupBodySchema,
  submitApplicationBodySchema,
  tokenQuerySchema,
} from '../../admin/influencerApplications/dto';

function parse<S extends ZodTypeAny>(schema: S, value: unknown, what: string): z.output<S> {
  const r = schema.safeParse(value);
  if (!r.success) throw new BadRequestError(`Invalid ${what}`, r.error.flatten());
  return r.data;
}

const uploadQuerySchema = z.object({ kind: z.enum(['PHOTO', 'MEDIA_KIT']) });

const LIMITS = {
  PHOTO: { bytes: 3 * 1024 * 1024, label: 'a JPG, PNG or WebP image up to 3 MB' },
  MEDIA_KIT: { bytes: 10 * 1024 * 1024, label: 'a PDF up to 10 MB' },
} as const;

/** Sniff the real type from the first bytes; the browser's mimetype is not trusted. */
function sniff(buf: Buffer): { mime: string; ext: string } | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mime: 'image/png', ext: 'png' };
  }
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return { mime: 'image/webp', ext: 'webp' };
  }
  if (buf.length >= 5 && buf.toString('ascii', 0, 5) === '%PDF-') return { mime: 'application/pdf', ext: 'pdf' };
  return null;
}

const TAGS = ['Partner Applications'];
const opts = (summary: string, rate?: { max: number; timeWindow: string }) => ({
  ...(rate ? { config: { rateLimit: rate } } : {}),
  schema: { tags: TAGS, summary },
});

/**
 * Public side of the partner programme: read the terms, upload a photo or
 * media kit, apply, check status and answer an information request.
 * No login; abuse is held back by rate limits, an optional captcha and the
 * duplicate rules in the service.
 */
const storefrontApplicationsController: FastifyPluginAsync = async (fastify) => {
  const svc = fastify.di.influencerApplicationService;

  fastify.get('/program', opts('Programme terms shown on the landing page'), async () => {
    return { status: 'success', data: await svc.publicProgram() };
  });

  fastify.post(
    '/uploads',
    opts('Upload a profile photo or media kit for an application', { max: 20, timeWindow: '1 hour' }),
    async (request, reply) => {
      const { kind } = parse(uploadQuerySchema, request.query, 'upload kind');
      const file = await request.file();
      if (!file) throw new BadRequestError('No file uploaded. Use multipart field "file".');
      const buffer = await file.toBuffer();
      const limit = LIMITS[kind];
      const type = sniff(buffer);
      const okType = kind === 'PHOTO' ? type && type.mime.startsWith('image/') : type?.mime === 'application/pdf';
      if (buffer.length === 0 || !okType || buffer.length > limit.bytes) {
        throw new BadRequestError(`Please upload ${limit.label}`);
      }
      const data = await svc.upload(kind, {
        filename: `upload.${type!.ext}`,
        mimeType: type!.mime,
        buffer,
      });
      return reply.status(201).send({ status: 'success', data });
    },
  );

  fastify.post(
    '/applications',
    opts('Apply to the partner programme', { max: 5, timeWindow: '1 hour' }),
    async (request, reply) => {
      const body = parse(submitApplicationBodySchema, request.body, 'application');
      const data = await svc.submit(body, {
        ip: clientIp(request),
        userAgent: request.headers['user-agent'] ?? null,
      });
      return reply.status(201).send({ status: 'success', data });
    },
  );

  fastify.post(
    '/applications/status',
    opts('Look up an application by number and email', { max: 20, timeWindow: '15 minutes' }),
    async (request) => {
      const body = parse(statusLookupBodySchema, request.body, 'lookup');
      return { status: 'success', data: await svc.publicStatus(body.applicationNumber, body.email) };
    },
  );

  fastify.get(
    '/applications/respond',
    opts('Read the information request behind an emailed link', { max: 30, timeWindow: '15 minutes' }),
    async (request) => {
      const { token } = parse(tokenQuerySchema, request.query, 'link');
      return { status: 'success', data: await svc.infoRequestByToken(token) };
    },
  );

  fastify.post(
    '/applications/respond',
    opts('Answer an information request', { max: 10, timeWindow: '15 minutes' }),
    async (request) => {
      const body = parse(respondBodySchema, request.body, 'reply');
      return { status: 'success', data: await svc.respondToInfoRequest(body) };
    },
  );
};

export default storefrontApplicationsController;

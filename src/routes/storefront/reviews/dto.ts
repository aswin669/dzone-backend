import { z } from 'zod';

import { normalizedStoreSchema } from '../orders/dto';

export const reviewProductIdParamSchema = z.object({
  productId: z.string().cuid(),
});

export const featuredReviewsQuerySchema = z.object({
  store: normalizedStoreSchema.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(6),
});

export const createReviewBodySchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  title: z.string().trim().max(150).nullable().optional(),
  comment: z.string().trim().min(1, 'Comment is required').max(3000),
  authorName: z.string().trim().max(120).optional(),
});

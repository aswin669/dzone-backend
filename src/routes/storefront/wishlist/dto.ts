import { z } from 'zod';

import { normalizedStoreSchema } from '../orders/dto';

export const wishlistQuerySchema = z.object({
  store: normalizedStoreSchema.optional(),
});

export const wishlistProductParamSchema = z.object({
  productId: z.string().cuid(),
});

export const toggleWishlistBodySchema = z.object({
  productId: z.string().cuid(),
  store: normalizedStoreSchema.optional(),
});

export const syncWishlistBodySchema = z.object({
  productIds: z.array(z.string().cuid()).default([]),
  store: normalizedStoreSchema.optional(),
});

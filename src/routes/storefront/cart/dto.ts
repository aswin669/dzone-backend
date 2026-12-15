import { z } from 'zod';

import { normalizedStoreSchema } from '../../../utils/validation';

export const cartQuerySchema = z.object({
  store: normalizedStoreSchema.optional(),
});

export const cartItemIdParamSchema = z.object({
  itemId: z.string().cuid(),
});

export const addCartItemBodySchema = z.object({
  productId: z.string().cuid(),
  size: z.string().trim().min(1).nullable().optional(),
  color: z.string().trim().min(1).nullable().optional(),
  qty: z.coerce.number().int().min(1).max(100).default(1),
  store: normalizedStoreSchema.optional(),
});

export const updateCartItemQtyBodySchema = z.object({
  qty: z.coerce.number().int().max(100),
});

export const mergeCartBodySchema = z.object({
  items: z.array(addCartItemBodySchema).optional(),
});

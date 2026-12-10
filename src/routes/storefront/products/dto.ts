import { z } from 'zod';

import { storeSlugSchema } from '../../admin/categories/dto';

export const productSortSchema = z.enum([
  'price_asc',
  'price_desc',
  'rating',
  'newest',
]);

export const storefrontProductListQuerySchema = z.object({
  store: storeSlugSchema.optional(),
  category: z.string().trim().min(1).optional(),
  subcategory: z.string().trim().min(1).optional(),
  search: z.string().trim().min(1).optional(),
  minPrice: z.coerce.number().nonnegative().optional(),
  maxPrice: z.coerce.number().nonnegative().optional(),
  isFeatured: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  isBestseller: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  isNewArrival: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  sort: productSortSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const bestsellersQuerySchema = z.object({
  store: storeSlugSchema.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

export const productIdOrSlugParamSchema = z.object({
  idOrSlug: z.string().trim().min(1),
});

export const productDetailQuerySchema = z.object({
  store: storeSlugSchema.optional(),
});

const checkStockItemSchema = z.object({
  productId: z.string().cuid(),
  size: z.string().trim().min(1).nullable().optional(),
  color: z.string().trim().min(1).nullable().optional(),
  qty: z.number().int().min(1),
});

export const checkStockBodySchema = z.union([
  z.array(checkStockItemSchema).min(1),
  z
    .object({
      items: z.array(checkStockItemSchema).min(1),
    })
    .transform((obj) => obj.items),
]);

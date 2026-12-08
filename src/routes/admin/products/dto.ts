import { z } from 'zod';

import { storeSlugSchema } from '../categories/dto';

export const productStatusSchema = z.enum(['Active', 'Draft', 'Archived']);

export const productIdParamSchema = z.object({
  id: z.string().cuid(),
});

export const productVariantInputSchema = z.object({
  id: z.string().cuid().optional(),
  size: z.string().trim().min(1).nullable().optional(),
  color: z.string().trim().min(1).nullable().optional(),
  sku: z.string().trim().min(1).nullable().optional(),
  price: z.number().nonnegative().nullable().optional(),
  stock: z.number().int().min(0),
});

export const adminProductListQuerySchema = z.object({
  store: storeSlugSchema.optional(),
  categoryId: z.string().cuid().optional(),
  subcategory: z.string().trim().min(1).optional(),
  status: productStatusSchema.optional(),
  isFeatured: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  isBestseller: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  lowStock: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  lowStockThreshold: z.coerce.number().int().min(0).default(5),
  search: z.string().trim().min(1).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const createProductBodySchema = z.object({
  store: storeSlugSchema,
  categoryId: z.string().cuid(),
  subcategory: z.string().trim().min(1).nullable().optional(),
  name: z.string().trim().min(1).max(200),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase kebab-case'),
  sku: z.string().trim().min(1).max(100),
  price: z.number().nonnegative(),
  oldPrice: z.number().nonnegative().nullable().optional(),
  discount: z.number().int().min(0).max(100).nullable().optional(),
  stock: z.number().int().min(0).optional(),
  status: productStatusSchema.optional(),
  isFeatured: z.boolean().optional(),
  isBestseller: z.boolean().optional(),
  tag: z.string().trim().max(60).nullable().optional(),
  image: z.string().trim().url(),
  gallery: z.array(z.string().trim().url()).optional(),
  description: z.string().trim().max(10000).nullable().optional(),
  specs: z.record(z.string(), z.string()).nullable().optional(),
  sizes: z.array(z.string().trim().min(1)).optional(),
  colors: z.array(z.string().trim().min(1)).optional(),
  variants: z.array(productVariantInputSchema).optional(),
});

export const updateProductBodySchema = createProductBodySchema.partial();

export const updateProductStatusBodySchema = z
  .object({
    status: productStatusSchema.optional(),
    isFeatured: z.boolean().optional(),
  })
  .refine(
    (data) => data.status !== undefined || data.isFeatured !== undefined,
    { message: 'At least one of status or isFeatured must be provided' },
  );

export const quickStockUpdateBodySchema = z.object({
  variantId: z.string().cuid().optional(),
  stock: z.number().int().min(0),
});

export const lowStockQuerySchema = z.object({
  store: storeSlugSchema.optional(),
  threshold: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(0).optional(),
});

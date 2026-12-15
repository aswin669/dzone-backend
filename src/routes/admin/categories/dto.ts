import { z } from 'zod';

import { normalizedStoreSchema } from '../../../utils/validation';

export const storeSlugSchema = normalizedStoreSchema;
export const categoryStatusSchema = z.enum(['Active', 'Inactive']);

export const adminCategoryListQuerySchema = z.object({
  store: storeSlugSchema.optional(),
  status: categoryStatusSchema.optional(),
  search: z.string().trim().min(1).optional(),
});

export const categoryIdParamSchema = z.object({
  id: z.string().cuid(),
});

export const createCategoryBodySchema = z
  .object({
    store: storeSlugSchema.optional(),
    stores: z.array(storeSlugSchema).min(1).optional(),
    name: z.string().trim().min(1).max(120),
    slug: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase kebab-case'),
    icon: z.string().trim().max(50).nullable().optional(),
    image: z.string().trim().url().nullable().optional(),
    bannerImage: z.string().trim().url().nullable().optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    subcategories: z.array(z.string().trim().min(1)).optional(),
    status: categoryStatusSchema.optional(),
    isVisible: z.boolean().optional(),
    sortOrder: z.number().int().min(0).optional(),
    seoTitle: z.string().trim().max(200).nullable().optional(),
    seoDescription: z.string().trim().max(500).nullable().optional(),
  })
  .refine(
    (data) =>
      (data.stores && data.stores.length > 0) || data.store !== undefined,
    { message: 'At least one storefront must be selected' },
  );

export const updateCategoryBodySchema = z.object({
  store: storeSlugSchema.optional(),
  stores: z.array(storeSlugSchema).min(1).optional(),
  name: z.string().trim().min(1).max(120).optional(),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase kebab-case')
    .optional(),
  icon: z.string().trim().max(50).nullable().optional(),
  image: z.string().trim().url().nullable().optional(),
  bannerImage: z.string().trim().url().nullable().optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  subcategories: z.array(z.string().trim().min(1)).optional(),
  status: categoryStatusSchema.optional(),
  isVisible: z.boolean().optional(),
  sortOrder: z.number().int().min(0).optional(),
  seoTitle: z.string().trim().max(200).nullable().optional(),
  seoDescription: z.string().trim().max(500).nullable().optional(),
  confirmStoreRemoval: z.boolean().optional(),
});

export const updateCategoryStatusBodySchema = z.object({
  status: categoryStatusSchema,
});

export const createSubcategoryBodySchema = z.object({
  name: z.string().trim().min(1).max(120),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(160)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase kebab-case')
    .optional(),
  icon: z.string().trim().max(50).nullable().optional(),
  image: z.string().trim().url().nullable().optional(),
  bannerImage: z.string().trim().url().nullable().optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  status: categoryStatusSchema.optional(),
  isVisible: z.boolean().optional(),
  sortOrder: z.number().int().min(0).optional(),
  seoTitle: z.string().trim().max(200).nullable().optional(),
  seoDescription: z.string().trim().max(500).nullable().optional(),
});

export const categoryImpactQuerySchema = z.object({
  store: storeSlugSchema,
});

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

export const productDimensionsSchema = z
  .object({
    length: z.number().nonnegative().nullable().optional(),
    width: z.number().nonnegative().nullable().optional(),
    height: z.number().nonnegative().nullable().optional(),
    unit: z.string().trim().max(20).nullable().optional(),
  })
  .nullable()
  .optional();

export const adminProductListQuerySchema = z.object({
  store: storeSlugSchema.optional(),
  categoryId: z.string().cuid().optional(),
  status: productStatusSchema.optional(),
  /** in: stock > 0, low: 0 < stock <= lowStockThreshold, out: stock = 0 */
  stock: z.enum(['in', 'low', 'out']).optional(),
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
  lowStock: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  lowStockThreshold: z.coerce.number().int().min(0).default(5),
  search: z.string().trim().min(1).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const baseProductFields = {
  store: storeSlugSchema.optional(),
  // May be empty for a Draft; publishing requires at least one (enforced in
  // the service and by a database CHECK constraint).
  stores: z.array(storeSlugSchema).optional(),
  categoryId: z.string().cuid(),
  /**
   * Category per storefront (one entry per ticked storefront). A ticked
   * storefront left out uses categoryId.
   */
  placements: z
    .array(
      z.object({
        store: storeSlugSchema,
        categoryId: z.string().cuid(),
      }),
    )
    .max(3)
    .optional(),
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
  isNewArrival: z.boolean().optional(),
  tag: z.string().trim().max(60).nullable().optional(),
  image: z.string().trim().url(),
  gallery: z
    .array(z.string().trim().url())
    .max(5, 'Maximum 6 product images allowed (1 primary + 5 gallery)')
    .optional(),
  description: z.string().trim().max(10000).nullable().optional(),
  specs: z.record(z.string(), z.string()).nullable().optional(),
  sizes: z.array(z.string().trim().min(1)).optional(),
  colors: z.array(z.string().trim().min(1)).optional(),
  weight: z.string().trim().max(60).nullable().optional(),
  dimensions: productDimensionsSchema,
  shippingWeightGrams: z.number().int().positive().max(100_000).nullable().optional(),
  packageLengthCm: z.number().positive().max(500).nullable().optional(),
  packageWidthCm: z.number().positive().max(500).nullable().optional(),
  packageHeightCm: z.number().positive().max(500).nullable().optional(),
  seoTitle: z.string().trim().max(200).nullable().optional(),
  seoDescription: z.string().trim().max(500).nullable().optional(),
  variants: z.array(productVariantInputSchema).optional(),
};

// The old price is shown crossed out as a discount, so it has to be the higher one.
const oldPriceIsHigher = (p: { price?: number; oldPrice?: number | null }) =>
  p.price === undefined || !p.oldPrice || p.oldPrice > p.price;
const oldPriceError = { message: 'Old price must be higher than the price', path: ['oldPrice'] };

export const createProductBodySchema = z
  .object(baseProductFields)
  .refine(oldPriceIsHigher, oldPriceError);

export const updateProductBodySchema = z
  .object(baseProductFields)
  .partial()
  .refine(oldPriceIsHigher, oldPriceError);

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

const storefrontChangeFields = {
  add: z.array(storeSlugSchema).default([]),
  remove: z.array(storeSlugSchema).default([]),
};

const hasStorefrontChange = (data: { add: string[]; remove: string[] }) =>
  data.add.length > 0 || data.remove.length > 0;

export const updateStorefrontsBodySchema = z
  .object(storefrontChangeFields)
  .refine(hasStorefrontChange, {
    message: 'Provide at least one storefront to add or remove',
  });

export const bulkUpdateStorefrontsBodySchema = z
  .object({
    productIds: z.array(z.string().cuid()).min(1).max(200),
    ...storefrontChangeFields,
  })
  .refine(hasStorefrontChange, {
    message: 'Provide at least one storefront to add or remove',
  });

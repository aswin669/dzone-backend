import { z } from 'zod';

import { normalizedStoreSchema } from '../../storefront/orders/dto';

export const marketingIdParamSchema = z.object({
  id: z.string().cuid(),
});

export const adminStoreQuerySchema = z.object({
  store: normalizedStoreSchema.optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

// --- BANNERS ---
export const createBannerBodySchema = z.object({
  store: normalizedStoreSchema,
  title: z.string().trim().min(1).max(200),
  subtitle: z.string().trim().max(500).nullable().optional(),
  ctaText: z.string().trim().max(100).nullable().optional(),
  ctaUrl: z.string().trim().max(500).nullable().optional(),
  desktopImage: z.string().trim().url(),
  mobileImage: z.string().trim().url().nullable().optional(),
  sortOrder: z.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
  schedule: z.string().trim().max(200).nullable().optional(),
  startsAt: z.coerce.date().nullable().optional(),
  endsAt: z.coerce.date().nullable().optional(),
});

export const updateBannerBodySchema = createBannerBodySchema.partial();

// --- FLASH SALES ---
export const createFlashSaleBodySchema = z.object({
  store: normalizedStoreSchema,
  name: z.string().trim().min(1).max(200),
  discountPercent: z.number().int().min(1).max(99),
  productIds: z.array(z.string().cuid()).optional(),
  startTime: z.coerce.date(),
  endTime: z.coerce.date(),
  isActive: z.boolean().optional(),
});

export const updateFlashSaleBodySchema = createFlashSaleBodySchema.partial();

// --- LIMITED DEALS ---
export const createDealBodySchema = z.object({
  store: normalizedStoreSchema,
  productId: z.string().cuid(),
  dealPrice: z.number().nonnegative(),
  originalPrice: z.number().nonnegative(),
  endTime: z.coerce.date(),
  isActive: z.boolean().optional(),
  stockClaimed: z.number().int().min(0).optional(),
});

export const updateDealBodySchema = createDealBodySchema.partial();

// --- COUPONS ---
export const adminCouponListQuerySchema = z.object({
  store: normalizedStoreSchema.optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  search: z.string().trim().min(1).optional(),
});

export const createCouponBodySchema = z.object({
  code: z.string().trim().min(2).max(50),
  store: normalizedStoreSchema.nullable().optional(),
  type: z.enum(['PERCENTAGE', 'FIXED']),
  value: z.number().positive(),
  minOrder: z.number().nonnegative().optional(),
  maxDiscount: z.number().positive().nullable().optional(),
  usageLimit: z.number().int().positive().nullable().optional(),
  perCustomerLimit: z.number().int().positive().nullable().optional(),
  expiryDate: z.coerce.date(),
  isActive: z.boolean().optional(),
});

export const updateCouponBodySchema = createCouponBodySchema.partial();

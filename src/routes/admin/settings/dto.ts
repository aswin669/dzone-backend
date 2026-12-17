import { z } from 'zod';

import { normalizedStoreSchema } from '../../storefront/orders/dto';

export const settingsStoreQuerySchema = z.object({
  store: normalizedStoreSchema.default('dream-moto'),
});

export const settingsStoreParamSchema = z.object({
  store: normalizedStoreSchema,
});

export const upsertStoreSettingsBodySchema = z.object({
  storeName: z.string().trim().min(1).max(150).optional(),
  tagline: z.string().trim().max(300).nullable().optional(),
  supportEmail: z.string().email().nullable().optional(),
  supportPhone: z.string().trim().max(30).nullable().optional(),
  currency: z.string().trim().min(1).max(10).optional(),
  currencySymbol: z.string().trim().min(1).max(10).optional(),
  freeShippingThreshold: z.number().int().min(0).optional(),
  standardShippingFee: z.number().int().min(0).optional(),
  expressShippingFee: z.number().int().min(0).optional(),
  taxPercentage: z.number().int().min(0).max(100).optional(),
  gstin: z.string().trim().max(30).nullable().optional(),
  address: z.string().trim().max(500).nullable().optional(),
  gateways: z.record(z.string(), z.unknown()).nullable().optional(),
  notifications: z.record(z.string(), z.unknown()).nullable().optional(),
  socialLinks: z.record(z.string(), z.unknown()).nullable().optional(),
  affiliateConfig: z.record(z.string(), z.unknown()).nullable().optional(),
  shippingConfig: z
    .object({
      defaultPackage: z
        .object({
          weightGrams: z.number().int().positive().max(100_000),
          lengthCm: z.number().positive().max(500),
          widthCm: z.number().positive().max(500),
          heightCm: z.number().positive().max(500),
        })
        .optional(),
    })
    .nullable()
    .optional(),
});

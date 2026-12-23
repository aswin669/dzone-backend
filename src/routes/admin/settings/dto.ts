import { z } from 'zod';

import { DELIVERY_PRICE_MODES } from '../../../utils/deliveryPricing';
import { normalizedStoreSchema } from '../../storefront/orders/dto';

export const settingsStoreQuerySchema = z.object({
  store: normalizedStoreSchema.default('dream-moto'),
});

export const settingsStoreParamSchema = z.object({
  store: normalizedStoreSchema,
});

export const courierPriceQuerySchema = z.object({
  pincode: z.string().trim().regex(/^[1-9]\d{5}$/, 'Enter a valid 6-digit pincode'),
  paymentMethod: z.enum(['COD', 'ONLINE']).default('ONLINE'),
  weightGrams: z.coerce.number().int().positive().max(100_000).optional(),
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
      priceMode: z.enum(DELIVERY_PRICE_MODES).optional(),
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

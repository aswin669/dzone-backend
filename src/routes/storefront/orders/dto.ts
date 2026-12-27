import { z } from 'zod';

import { isPostalCode, phoneSchema, PINCODE_MESSAGE } from '../../../utils/fields';

export const normalizedStoreSchema = z.preprocess((val) => {
  if (typeof val === 'string') {
    const upper = val.trim().toUpperCase();
    if (upper === 'D_ZONE' || upper === 'D-ZONE' || upper === 'DZONE') {
      return 'd-zone';
    }
    if (upper === 'DREAM_MOTO' || upper === 'DREAM-MOTO') return 'dream-moto';
    if (upper === 'DREAM_DECORE' || upper === 'DREAM-DECORE') {
      return 'dream-decore';
    }
  }
  return val;
}, z.enum(['d-zone', 'dream-moto', 'dream-decore']));

export const myOrdersQuerySchema = z.object({
  store: normalizedStoreSchema.optional(),
});

export const orderIdParamSchema = z.object({
  id: z.string().cuid(),
});

export const trackOrderParamSchema = z.object({
  orderNumber: z.string().trim().min(1),
});

export const cancelOrderBodySchema = z
  .object({
    reason: z.string().trim().max(500).optional(),
  })
  .optional();

export const returnRequestBodySchema = z.object({
  reason: z.string().trim().min(3, 'Tell us why you want to return this order').max(200),
  details: z.string().trim().max(1000).nullable().optional(),
});

export const shippingAddressSchema = z.object({
  line1: z.string().trim().min(1).max(300),
  line2: z.string().trim().max(300).nullable().optional(),
  city: z.string().trim().min(1).max(100),
  state: z.string().trim().min(1).max(100),
  postalCode: z.string().trim().min(1).max(30),
  country: z.string().trim().min(1).max(100).default('India'),
}).refine((v) => isPostalCode(v.postalCode, v.country), { message: PINCODE_MESSAGE, path: ['postalCode'] });

export const placeOrderItemSchema = z.object({
  productId: z.string().cuid(),
  originStore: normalizedStoreSchema.optional(),
  size: z.string().trim().min(1).nullable().optional(),
  color: z.string().trim().min(1).nullable().optional(),
  qty: z.number().int().min(1).max(100),
});

export const shippingQuoteBodySchema = z.object({
  pincode: z.string().trim().regex(/^[1-9]\d{5}$/, 'Enter a valid 6-digit pincode'),
  paymentMethod: z.enum(['COD', 'ONLINE']).default('ONLINE'),
  originStore: normalizedStoreSchema.optional(),
  items: z.array(placeOrderItemSchema).min(1, 'Cart is empty').max(100),
});

export const placeOrderBodySchema = z.object({
  originStore: normalizedStoreSchema.optional(),
  customerName: z.string().trim().min(1).max(150),
  customerEmail: z.string().email(),
  customerPhone: phoneSchema,
  shippingAddress: shippingAddressSchema,
  paymentMethod: z.enum(['COD', 'ONLINE']),
  couponCode: z.string().trim().max(50).nullable().optional(),
  affiliate: z
    .object({
      code: z.string().trim().min(1).max(40),
      clickId: z.string().trim().max(40).nullable().optional(),
    })
    .nullable()
    .optional(),
  expectedSubtotal: z.number().nonnegative().optional(),
  items: z.array(placeOrderItemSchema).min(1, 'Cart is empty'),
});

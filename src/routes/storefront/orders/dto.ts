import { z } from 'zod';

export const normalizedStoreSchema = z.preprocess((val) => {
  if (val === 'DREAM_MOTO') return 'dream-moto';
  if (val === 'DREAM_DECORE') return 'dream-decore';
  return val;
}, z.enum(['dream-moto', 'dream-decore']));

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

export const shippingAddressSchema = z.object({
  line1: z.string().trim().min(1).max(300),
  line2: z.string().trim().max(300).nullable().optional(),
  city: z.string().trim().min(1).max(100),
  state: z.string().trim().min(1).max(100),
  postalCode: z.string().trim().min(1).max(30),
  country: z.string().trim().min(1).max(100).default('India'),
});

export const placeOrderItemSchema = z.object({
  productId: z.string().cuid(),
  size: z.string().trim().min(1).nullable().optional(),
  color: z.string().trim().min(1).nullable().optional(),
  qty: z.number().int().min(1).max(100),
});

export const placeOrderBodySchema = z.object({
  customerName: z.string().trim().min(1).max(150),
  customerEmail: z.string().email(),
  customerPhone: z.string().trim().min(6).max(30),
  shippingAddress: shippingAddressSchema,
  paymentMethod: z.enum(['COD', 'ONLINE']),
  couponCode: z.string().trim().max(50).nullable().optional(),
  items: z.array(placeOrderItemSchema).min(1, 'Cart is empty'),
});

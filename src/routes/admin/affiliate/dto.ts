import { z } from 'zod';

import { normalizedStoreSchema } from '../../storefront/orders/dto';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

const page = z.coerce.number().int().min(1).default(1);
const limit = z.coerce.number().int().min(1).max(100).default(20);

/** from/to as YYYY-MM-DD in UTC; `to` is inclusive. */
const dateRange = {
  from: isoDate.optional(),
  to: isoDate.optional(),
};

export function toRange(q: { from?: string; to?: string }): { from?: Date; to?: Date } {
  const from = q.from ? new Date(`${q.from}T00:00:00.000Z`) : undefined;
  const to = q.to ? new Date(new Date(`${q.to}T00:00:00.000Z`).getTime() + 86_400_000) : undefined;
  return { from, to };
}

const checkRange = <T extends { from?: string; to?: string }>(q: T) =>
  !q.from || !q.to || q.from <= q.to;
const rangeMessage = { message: '`from` must be on or before `to`', path: ['from'] };

export const idParamSchema = z.object({ id: z.string().min(1).max(40) });

const referralCode = z
  .string()
  .trim()
  .min(3)
  .max(24)
  .regex(/^[A-Za-z0-9-]+$/, 'Letters, digits and dashes only');

const socialProfileSchema = z.object({
  platform: z.enum(['INSTAGRAM', 'YOUTUBE', 'FACEBOOK', 'TIKTOK', 'X', 'WEBSITE', 'OTHER']),
  url: z.string().trim().url().max(500).refine((u) => /^https?:\/\//i.test(u), 'Use an http(s) link'),
  handle: z.string().trim().max(100).nullable().optional().transform((v) => v || null),
  followers: z.number().int().min(0).nullable().optional().transform((v) => v ?? null),
});

const optionalText = (max: number) =>
  z.string().trim().max(max).nullable().optional().transform((v) => (v === undefined ? undefined : v || null));

const influencerFields = {
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  phone: optionalText(30),
  avatar: z.string().trim().url().max(500).nullable().optional(),
  city: optionalText(100),
  country: optionalText(100),
  niche: optionalText(100),
  notes: optionalText(2000),
  commissionRate: z.number().min(0).max(100),
  cookieDays: z.number().int().min(1).max(365),
  socialProfiles: z.array(socialProfileSchema).max(10),
};

export const createInfluencerBodySchema = z.object({
  ...influencerFields,
  cookieDays: influencerFields.cookieDays.default(30),
  socialProfiles: influencerFields.socialProfiles.default([]),
  referralCode: referralCode.nullable().optional(),
});

export const updateInfluencerBodySchema = z
  .object({ ...influencerFields, referralCode })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export const influencerStatusBodySchema = z
  .object({
    status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']),
    reason: z.string().trim().max(500).nullable().optional(),
  })
  .refine((v) => v.status !== 'SUSPENDED' || (v.reason && v.reason.length >= 3), {
    message: 'A reason is required to suspend an influencer',
    path: ['reason'],
  });

export const influencerListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']).optional(),
  store: normalizedStoreSchema.optional(),
  page,
  limit,
});

export const storeQuerySchema = z.object({ store: normalizedStoreSchema.optional() });

export const couponListQuerySchema = z.object({
  influencerId: z.string().max(40).optional(),
  search: z.string().trim().max(50).optional(),
  store: normalizedStoreSchema.optional(),
});

export const createCouponBodySchema = z.object({
  influencerId: z.string().min(1).max(40),
  code: z
    .string()
    .trim()
    .min(3)
    .max(30)
    .regex(/^[A-Za-z0-9-]+$/, 'Letters, digits and dashes only'),
  store: normalizedStoreSchema.nullable().optional().transform((v) => v ?? null),
  type: z.enum(['PERCENTAGE', 'FIXED']),
  value: z.number().positive(),
  minOrder: z.number().min(0).optional(),
  maxDiscount: z.number().positive().nullable().optional(),
  usageLimit: z.number().int().positive().nullable().optional(),
  expiryDate: isoDate,
});

export const couponActiveBodySchema = z.object({ isActive: z.boolean() });

export const clickListQuerySchema = z
  .object({
    influencerId: z.string().max(40).optional(),
    store: normalizedStoreSchema.optional(),
    converted: z.enum(['true', 'false']).optional().transform((v) => (v === undefined ? undefined : v === 'true')),
    ...dateRange,
    page,
    limit,
  })
  .refine(checkRange, rangeMessage);

export const commissionListQuerySchema = z
  .object({
    influencerId: z.string().max(40).optional(),
    status: z.enum(['PENDING', 'APPROVED', 'PAID', 'REVERSED']).optional(),
    store: normalizedStoreSchema.optional(),
    search: z.string().trim().max(100).optional(),
    ...dateRange,
    page,
    limit,
  })
  .refine(checkRange, rangeMessage);

export const reverseBodySchema = z.object({ reason: z.string().trim().min(3).max(300) });

export const payoutListQuerySchema = z.object({
  influencerId: z.string().max(40).optional(),
  status: z.enum(['PENDING', 'PAID', 'CANCELLED']).optional(),
  page,
  limit,
});

export const createPayoutBodySchema = z.object({
  influencerId: z.string().min(1).max(40),
  commissionIds: z.array(z.string().min(1).max(40)).min(1).max(500),
  method: z.enum(['UPI', 'BANK_TRANSFER', 'OTHER']),
  transactionRef: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  markPaid: z.boolean().default(false),
});

export const markPaidBodySchema = z.object({
  transactionRef: z.string().trim().min(3).max(120),
});

export const overviewQuerySchema = z
  .object({ store: normalizedStoreSchema.optional(), ...dateRange })
  .refine(checkRange, rangeMessage);

// Storefront
export const trackClickBodySchema = z.object({
  code: z.string().trim().min(1).max(40),
  store: normalizedStoreSchema,
  visitorId: z.string().trim().min(8).max(64),
  landingPath: z.string().trim().max(500).nullable().optional(),
  referrer: z.string().trim().max(500).nullable().optional(),
});

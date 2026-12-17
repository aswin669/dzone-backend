import { z } from 'zod';

import { normalizedStoreSchema } from '../../storefront/orders/dto';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const httpUrl = z
  .string()
  .trim()
  .url()
  .max(500)
  .refine((u) => /^https?:\/\//i.test(u), 'Use an http(s) link');
const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const optionalText = (max: number) =>
  z.string().trim().max(max).nullable().optional().transform((v) => v || null);
const tag = z.string().trim().min(1).max(40);
const id = z.string().trim().min(1).max(40);

export const PLATFORMS = ['INSTAGRAM', 'YOUTUBE', 'FACEBOOK', 'TIKTOK', 'X', 'WEBSITE', 'OTHER'] as const;
export const AGE_GROUPS = ['13-17', '18-24', '25-34', '35-44', '45+', 'Mixed'] as const;
export const CONTACT_METHODS = ['EMAIL', 'PHONE', 'WHATSAPP'] as const;

export const socialProfileInputSchema = z.object({
  platform: z.enum(PLATFORMS),
  url: httpUrl,
  handle: optionalText(100),
  followers: z.number().int().min(0).max(2_000_000_000),
  engagementRate: z.number().min(0).max(100).nullable().optional().transform((v) => v ?? null),
  primaryCategory: optionalText(60),
});

/** The public form. Mirrors the steps in the storefront's apply page. */
export const submitApplicationBodySchema = z.object({
  // 1. Personal
  fullName: text(2, 120),
  email: z.string().trim().email().max(200),
  phone: z
    .string()
    .trim()
    .min(7)
    .max(30)
    .regex(/^[+\d][\d\s()-]{6,}$/, 'Enter a valid phone number'),
  country: text(2, 100),
  city: text(2, 100),
  profilePhotoUploadId: id.nullable().optional(),
  // 2. Social profiles
  socialProfiles: z.array(socialProfileInputSchema).min(1, 'Add at least one social profile').max(10),
  // 3. Content and audience
  contentCategories: z.array(tag).min(1, 'Pick at least one category').max(10),
  audienceCountry: text(2, 100),
  audienceAgeGroup: z.enum(AGE_GROUPS),
  totalFollowers: z.number().int().min(0).max(2_000_000_000).nullable().optional(),
  // 4. About you
  introduction: text(30, 2000),
  whyCollaborate: text(30, 2000),
  previousCollaborations: optionalText(2000),
  portfolioUrl: httpUrl.nullable().optional(),
  mediaKitUploadId: id.nullable().optional(),
  preferredCollabTypes: z.array(tag).max(10).default([]),
  preferredContact: z.enum(CONTACT_METHODS),
  // 5. Consent
  acceptTerms: z.literal(true, { errorMap: () => ({ message: 'You must accept the programme terms' }) }),
  acceptPrivacy: z.literal(true, { errorMap: () => ({ message: 'You must accept the privacy policy' }) }),
  termsVersion: text(1, 40),
  captchaToken: z.string().max(4000).nullable().optional(),
});

export const statusLookupBodySchema = z.object({
  applicationNumber: z.string().trim().min(5).max(30),
  email: z.string().trim().email().max(200),
});

export const tokenQuerySchema = z.object({ token: z.string().trim().min(20).max(200) });

export const respondBodySchema = z.object({
  token: z.string().trim().min(20).max(200),
  response: text(5, 3000),
  portfolioUrl: httpUrl.nullable().optional(),
  mediaKitUploadId: id.nullable().optional(),
});

// Admin ------------------------------------------------------------------------

export const applicationListQuerySchema = z
  .object({
    status: z.enum(['PENDING', 'UNDER_REVIEW', 'INFO_REQUESTED', 'APPROVED', 'REJECTED', 'WITHDRAWN']).optional(),
    platform: z.enum(PLATFORMS).optional(),
    category: tag.optional(),
    search: z.string().trim().max(100).optional(),
    from: isoDate.optional(),
    to: isoDate.optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    message: '`from` must be on or before `to`',
    path: ['from'],
  });

export const idParamSchema = z.object({ id });

export const requestInfoBodySchema = z.object({ message: text(10, 2000) });
export const rejectBodySchema = z.object({ reason: text(10, 2000) });
export const noteBodySchema = z.object({ body: text(1, 4000) });

export const approveBodySchema = z.object({
  referralCode: z
    .string()
    .trim()
    .min(3)
    .max(24)
    .regex(/^[A-Za-z0-9-]+$/, 'Letters, digits and dashes only')
    .nullable()
    .optional(),
  commissionRate: z.number().min(0).max(100).optional(),
  cookieDays: z.number().int().min(1).max(365).optional(),
  note: optionalText(1000),
  coupon: z
    .object({
      code: z.string().trim().min(3).max(30).regex(/^[A-Za-z0-9-]+$/, 'Letters, digits and dashes only'),
      store: normalizedStoreSchema.nullable().optional().transform((v) => v ?? null),
      type: z.enum(['PERCENTAGE', 'FIXED']),
      value: z.number().positive(),
      minOrder: z.number().min(0).optional(),
      maxDiscount: z.number().positive().nullable().optional(),
      usageLimit: z.number().int().positive().nullable().optional(),
      expiryDate: isoDate,
    })
    .refine((c) => c.type !== 'PERCENTAGE' || c.value <= 100, {
      message: 'A percentage coupon cannot exceed 100%',
      path: ['value'],
    })
    .nullable()
    .optional(),
});

export const programConfigBodySchema = z
  .object({
    defaultCommissionRate: z.number().min(0).max(100),
    cookieDays: z.number().int().min(1).max(365),
    termsVersion: text(1, 40),
    termsUrl: httpUrl.nullable(),
    privacyUrl: httpUrl.nullable(),
    duplicateCheck: z
      .object({
        byEmail: z.boolean(),
        byPhone: z.boolean(),
        bySocialUrl: z.boolean(),
        reapplyAfterRejectionDays: z.number().int().min(0).max(3650),
        blockIfActiveInfluencer: z.boolean(),
      })
      .partial(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

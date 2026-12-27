import { z } from 'zod';

import { isPostalCode, phoneSchema, PINCODE_MESSAGE } from '../../../utils/fields';

export const addressIdParamSchema = z.object({
  id: z.string().cuid(),
});

export const updateProfileBodySchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  phone: phoneSchema.nullable().optional(),
  avatar: z.string().trim().url().nullable().optional(),
});

const addressBody = z.object({
  name: z.string().trim().min(1).max(120),
  phone: phoneSchema,
  line1: z.string().trim().min(1).max(300),
  line2: z.string().trim().max(300).nullable().optional(),
  city: z.string().trim().min(1).max(100),
  state: z.string().trim().min(1).max(100),
  postalCode: z.string().trim().min(1).max(30),
  country: z.string().trim().min(1).max(100).default('India'),
  type: z.enum(['Home', 'Work', 'Office']).default('Home'),
  isDefault: z.boolean().optional(),
});

const pincodeRule = {
  check: (v: { postalCode?: string; country?: string }) =>
    v.postalCode === undefined || isPostalCode(v.postalCode, v.country),
  error: { message: PINCODE_MESSAGE, path: ['postalCode'] },
};

export const createAddressBodySchema = addressBody.refine(pincodeRule.check, pincodeRule.error);

export const updateAddressBodySchema = addressBody.partial().refine(pincodeRule.check, pincodeRule.error);

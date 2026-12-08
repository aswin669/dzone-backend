import { z } from 'zod';

export const addressIdParamSchema = z.object({
  id: z.string().cuid(),
});

export const updateProfileBodySchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  phone: z.string().trim().min(6).max(30).nullable().optional(),
  avatar: z.string().trim().url().nullable().optional(),
});

export const createAddressBodySchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().min(6).max(30),
  line1: z.string().trim().min(1).max(300),
  line2: z.string().trim().max(300).nullable().optional(),
  city: z.string().trim().min(1).max(100),
  state: z.string().trim().min(1).max(100),
  postalCode: z.string().trim().min(1).max(30),
  country: z.string().trim().min(1).max(100).default('India'),
  type: z.enum(['Home', 'Work', 'Office']).default('Home'),
  isDefault: z.boolean().optional(),
});

export const updateAddressBodySchema = createAddressBodySchema.partial();

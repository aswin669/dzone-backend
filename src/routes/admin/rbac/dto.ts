import { z } from 'zod';

import { passwordSchema } from '../../../utils/fields';
import { isKnownPermission } from '../../../utils/permissions';
import { normalizedStoreSchema } from '../../../utils/validation';

const permissionKeySchema = z
  .string()
  .trim()
  .min(1)
  .refine(isKnownPermission, (key) => ({ message: `Unknown permission "${key}"` }));

/** Empty array = all storefronts. */
const allowedStoresSchema = z
  .array(normalizedStoreSchema)
  .max(3)
  .transform((stores) => Array.from(new Set(stores)));

export const rbacIdParamSchema = z.object({
  id: z.string().cuid(),
});

export const adminLoginBodySchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const refreshTokenBodySchema = z.object({
  refreshToken: z.string().trim().min(1, 'Refresh token is required'),
});

export const createAdminRoleBodySchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).nullable().optional(),
  permissions: z.array(permissionKeySchema).min(1),
});

export const updateAdminRoleBodySchema = createAdminRoleBodySchema.partial();

export const createAdminOperatorBodySchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().email(),
  password: passwordSchema,
  avatar: z.string().trim().url().nullable().optional(),
  roleId: z.string().cuid(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  allowedStores: allowedStoresSchema.optional(),
});

export const updateAdminOperatorBodySchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  avatar: z.string().trim().url().nullable().optional(),
  roleId: z.string().cuid().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  allowedStores: allowedStoresSchema.optional(),
});

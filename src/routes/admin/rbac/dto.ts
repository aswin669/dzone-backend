import { z } from 'zod';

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
  permissions: z.array(z.string().trim().min(1)).min(1),
});

export const updateAdminRoleBodySchema = createAdminRoleBodySchema.partial();

export const createAdminOperatorBodySchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().email(),
  password: z.string().min(6).max(128),
  avatar: z.string().trim().url().nullable().optional(),
  roleId: z.string().cuid(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
});

export const updateAdminOperatorBodySchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  avatar: z.string().trim().url().nullable().optional(),
  roleId: z.string().cuid().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
});

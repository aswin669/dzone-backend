import { z } from 'zod';

import { passwordSchema, phoneSchema } from '../../../utils/fields';

export const customerRegisterBodySchema = z.object({
  email: z.string().email(),
  password: passwordSchema,
  name: z.string().trim().min(1).max(120).nullable().optional(),
  phone: z.preprocess((v) => (v === '' ? null : v), phoneSchema.nullable().optional()),
});

export const customerLoginBodySchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const forgotPasswordBodySchema = z.object({
  email: z.string().email(),
});

export const resetPasswordBodySchema = z.object({
  token: z.string().trim().min(1, 'Reset token is required'),
  newPassword: passwordSchema,
});

export const changePasswordBodySchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password').max(128),
  newPassword: passwordSchema,
});

export const verifyEmailBodySchema = z.object({
  token: z.string().trim().min(1, 'Verification token is required').max(200),
});

export const refreshTokenBodySchema = z.object({
  refreshToken: z.string().trim().min(1, 'Refresh token is required'),
});

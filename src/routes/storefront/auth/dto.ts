import { z } from 'zod';

export const customerRegisterBodySchema = z.object({
  email: z.string().email(),
  password: z.string().min(6).max(128),
  name: z.string().trim().min(1).max(120).nullable().optional(),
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
  newPassword: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128),
});

export const refreshTokenBodySchema = z.object({
  refreshToken: z.string().trim().min(1, 'Refresh token is required'),
});

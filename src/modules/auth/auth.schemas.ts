import { z } from 'zod';
import { env } from '../../config/env.js';

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export const registerSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z
    .string()
    .min(env.AUTH_PASSWORD_MIN_LENGTH)
    .max(128)
    .refine((value) => /[A-Za-z]/.test(value) && /\d/.test(value), {
      message: 'Password must include at least one letter and one number',
    }),
  displayName: z.string().trim().min(1).max(120),
});

export const loginSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(1).max(128),
});

export const addMemberSchema = z.object({
  email: z.string().trim().email().max(320),
  role: z.enum(['editor', 'reviewer']),
});

export const updateMemberRoleSchema = z.object({
  role: z.enum(['editor', 'reviewer']),
});

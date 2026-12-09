import { z } from 'zod';
import { SYSTEM_ROLES } from './permissions';

export const createUserRequest = z.object({
  name: z.string().trim().min(2).max(200),
  email: z.string().trim().toLowerCase().email(),
  phone: z.string().trim().min(8).max(20).optional(),
  password: z.string().min(10).max(200),
  role: z.enum(SYSTEM_ROLES),
});
export type CreateUserRequest = z.infer<typeof createUserRequest>;

export const updateUserRequest = z.object({
  name: z.string().trim().min(2).max(200).optional(),
  phone: z.string().trim().min(8).max(20).nullable().optional(),
  role: z.enum(SYSTEM_ROLES).optional(),
  isActive: z.boolean().optional(),
});
export type UpdateUserRequest = z.infer<typeof updateUserRequest>;

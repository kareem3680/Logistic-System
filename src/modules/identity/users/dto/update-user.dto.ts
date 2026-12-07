import { z } from 'zod';
import { emailString } from '../../../../common/dto/common.schemas.js';

export const updateUserRoleSchema = z.object({
  role: z
    .enum(['admin', 'employee', 'driver'], {
      error: 'Role must be either admin, employee, or driver',
    })
    .optional(),
  position: z
    .string({ error: 'Position must be a string' })
    .trim()
    .max(100)
    .optional(),
});
export type UpdateUserRoleDto = z.infer<typeof updateUserRoleSchema>;

export const updateMyDataSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, 'Name must be at least 3 characters')
    .max(32, 'Name must be at most 32 characters')
    .optional(),
  email: emailString('Invalid email format').optional(),
  phone: z.string().trim().max(30).optional(),
});
export type UpdateMyDataDto = z.infer<typeof updateMyDataSchema>;

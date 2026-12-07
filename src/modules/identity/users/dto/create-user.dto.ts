import { z } from 'zod';
import {
  emailString,
  isoDate,
  objectId,
} from '../../../../common/dto/common.schemas.js';
import { newPassword } from '../../auth/dto/password.rules.js';

export const createUserSchema = z
  .object({
    name: z
      .string({ error: 'name is required' })
      .trim()
      .min(1, 'name is required')
      .min(3, 'name must be at least 3 characters')
      .max(30, 'name must be at most 30 characters'),
    email: emailString('email must be valid'),
    phone: z.string().trim().max(30).optional(),
    password: newPassword(
      'password is required',
      'password must be at least 5 characters',
    ),
    passwordConfirmation: z
      .string({ error: 'password confirmation is required' })
      .min(1, 'password confirmation is required'),
    position: z
      .string({ error: 'Position must be a string' })
      .trim()
      .max(100)
      .optional(),
    hireDate: isoDate('hireDate must be a valid date').optional(),
    role: z
      .enum(['super-admin', 'admin', 'employee', 'driver'], {
        error: 'Role must be either admin, employee, or driver',
      })
      .optional(),
    companyId: objectId('Invalid companyId').optional(),
  })
  .refine((body) => body.passwordConfirmation === body.password, {
    path: ['passwordConfirmation'],
    message: 'Password confirmation does not match password',
  });
export type CreateUserDto = z.infer<typeof createUserSchema>;

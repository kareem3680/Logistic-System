import { z } from 'zod';
import { emailString } from '../../../../common/dto/common.schemas.js';

export const loginSchema = z.object({
  email: emailString('Invalid email format'),
  password: z
    .string({ error: 'password is required' })
    .min(1, 'password is required')
    .max(128),
});
export type LoginDto = z.infer<typeof loginSchema>;

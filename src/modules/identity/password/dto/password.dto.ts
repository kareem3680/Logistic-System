import { z } from 'zod';
import { emailString } from '../../../../common/dto/common.schemas.js';
import { newPassword } from '../../auth/dto/password.rules.js';

export const updatePasswordSchema = z
  .object({
    currentPassword: z
      .string({ error: 'Current password is required' })
      .min(1, 'Current password is required')
      .max(128),
    newPassword: newPassword(
      'password is required',
      'password must be at least 5 characters',
    ),
    newPasswordConfirm: z
      .string({ error: 'newPasswordConfirm is required' })
      .min(1, 'newPasswordConfirm is required'),
  })
  .refine((b) => b.newPasswordConfirm === b.newPassword, {
    path: ['newPasswordConfirm'],
    message: 'newPasswordConfirm does not match NewPassword',
  });
export type UpdatePasswordDto = z.infer<typeof updatePasswordSchema>;

export const sendResetCodeSchema = z.object({
  email: emailString('Invalid email format'),
});
export type SendResetCodeDto = z.infer<typeof sendResetCodeSchema>;

export const verifyResetCodeSchema = z.object({
  email: emailString('Invalid email format'),
  resetCode: z
    .string({ error: 'resetCode is required' })
    .trim()
    .regex(/^\d{6}$/, 'Invalid or expired reset code'),
});
export type VerifyResetCodeDto = z.infer<typeof verifyResetCodeSchema>;

export const resetPasswordSchema = z
  .object({
    email: emailString('Invalid email format'),
    newPassword: newPassword(
      'newPassword is required',
      'newPassword must be at least 5 characters',
    ),
    confirmNewPassword: z
      .string({ error: 'confirmNewPassword is required' })
      .min(1, 'confirmNewPassword is required'),
  })
  .refine((b) => b.confirmNewPassword === b.newPassword, {
    path: ['confirmNewPassword'],
    message: 'confirmNewPassword does not match newPassword',
  });
export type ResetPasswordDto = z.infer<typeof resetPasswordSchema>;

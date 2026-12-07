import { z } from 'zod';
import type { Setting } from '../../entities/setting.schema.js';

const value = z
  .union([z.number(), z.string().trim().min(1)], {
    error: (issue) =>
      issue.input === undefined || issue.input === ''
        ? 'Value is required'
        : 'Value must be a number',
  })
  .pipe(z.coerce.number({ error: 'Value must be a number' }))
  .refine((n) => Number.isFinite(n), 'Value must be a number');

export const createSettingSchema = z.object({
  key: z
    .string({ error: 'Key is required' })
    .trim()
    .min(1, 'Key is required')
    .min(2, 'Key must be at least 2 characters')
    .max(100, 'Key must be at most 100 characters'),
  value,
});
export type CreateSettingDto = z.infer<typeof createSettingSchema>;

export const updateSettingSchema = z.object({ value });
export type UpdateSettingDto = z.infer<typeof updateSettingSchema>;

/** The legacy `sanitizeSetting`. */
export const toSettingResponse = (setting: Setting) => ({
  id: setting._id,
  key: setting.key,
  value: setting.value,
});
